import datetime

from config import TRAINER_TYPE_DICT, TYPE_DICT
from geopy.extra.rate_limiter import RateLimiter
from geopy.geocoders import Nominatim
from sqlalchemy import (
    Column,
    Float,
    Integer,
    Interval,
    String,
    create_engine,
    inspect,
    text,
)
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

Base = declarative_base()


# reverse the location (lat, lon) -> location detail. Nominatim's usage
# policy asks for an identifying user agent (not a random one) and at most one
# request per second; RateLimiter spaces the calls and retries after a pause.
g = Nominatim(user_agent="tracks")
reverse_geocode = RateLimiter(
    g.reverse,
    min_delay_seconds=1,
    max_retries=2,
    error_wait_seconds=5,
    swallow_exceptions=True,
    return_value_on_exception=None,
)


ACTIVITY_KEYS = [
    "activity_id",
    "name",
    "distance",
    "moving_time",
    "type",
    "start_date",
    "start_date_local",
    "location_country",
    "summary_polyline",
    "average_heartrate",
    "average_speed",
    "elevation_gain",
    "source",
]


class Activity(Base):
    __tablename__ = "activities"

    activity_id = Column(Integer, primary_key=True)
    name = Column(String)
    distance = Column(Float)
    moving_time = Column(Interval)
    elapsed_time = Column(Interval)
    type = Column(String)
    start_date = Column(String)
    start_date_local = Column(String)
    location_country = Column(String)
    summary_polyline = Column(String)
    average_heartrate = Column(Float)
    average_speed = Column(Float)
    elevation_gain = Column(Float)
    streak = None
    source = Column(String)
    # recording gaps in the route, JSON [[lat, lng, lat, lng], ...], found
    # by hand with route_gaps.py; NULL when it has none
    gaps = Column(String)
    # the bike picked for the activity on strava (its gear id, digits only);
    # NULL when none was picked
    bike_id = Column(Integer)

    def to_dict(self):
        out = {}
        for key in ACTIVITY_KEYS:
            attr = getattr(self, key)
            if isinstance(attr, (datetime.timedelta, datetime.datetime)):
                out[key] = str(attr)
            else:
                out[key] = attr

        if self.streak:
            out["streak"] = self.streak

        return out


def update_or_create_activity(session, incoming):
    created = False
    try:
        activity = (
            session.query(Activity).filter_by(activity_id=int(incoming.id)).first()
        )
        type = incoming.type
        source = incoming.source if hasattr(incoming, "source") else "gpx"
        # strava: `type` collapses racket/gym sports into "Workout"; the newer
        # `sport_type` keeps them apart (Badminton, TableTennis, ...). Prefer it
        # whenever we know how to map it, otherwise fall back to `type`.
        sport_type = getattr(incoming, "sport_type", None)
        sport_type = getattr(sport_type, "root", sport_type)  # stravalib RootModel
        if sport_type in TYPE_DICT:
            type = TYPE_DICT[sport_type]
        elif incoming.type in TYPE_DICT:
            type = TYPE_DICT[incoming.type]
        # strava records a treadmill run / turbo-trainer ride as a plain
        # Run / Ride and only sets `trainer`; promote those to indoor types.
        if getattr(incoming, "trainer", False):
            type = TRAINER_TYPE_DICT.get(type, type)

        current_elevation_gain = 0.0  # default value

        # https://github.com/stravalib/stravalib/blob/main/src/stravalib/strava_model.py#L639C1-L643C41
        if (
            hasattr(incoming, "total_elevation_gain")
            and incoming.total_elevation_gain is not None
        ):
            current_elevation_gain = float(incoming.total_elevation_gain)
        elif (
            hasattr(incoming, "elevation_gain") and incoming.elevation_gain is not None
        ):
            current_elevation_gain = float(incoming.elevation_gain)

        if not activity:
            start_point = incoming.start_latlng
            location_country = getattr(incoming, "location_country", "")
            # or China for #176 to fix
            if not location_country and start_point or location_country == "China":
                location = reverse_geocode(
                    f"{start_point.lat}, {start_point.lon}", language="zh-CN"  # type: ignore
                )
                if location:
                    location_country = str(location)

            activity = Activity(
                activity_id=incoming.id,
                name=incoming.name,
                distance=incoming.distance,
                moving_time=incoming.moving_time,
                elapsed_time=incoming.elapsed_time,
                type=type,
                start_date=incoming.start_date,
                start_date_local=incoming.start_date_local,
                location_country=location_country,
                average_heartrate=incoming.average_heartrate,
                average_speed=float(incoming.average_speed),
                elevation_gain=current_elevation_gain,
                summary_polyline=(incoming.map and incoming.map.summary_polyline or ""),
                source=source,
                bike_id=getattr(incoming, "bike_id", None),
            )
            session.add(activity)
            created = True
        else:
            activity.name = incoming.name
            activity.distance = float(incoming.distance)
            activity.moving_time = incoming.moving_time
            activity.elapsed_time = incoming.elapsed_time
            activity.type = type
            activity.average_heartrate = incoming.average_heartrate
            activity.average_speed = float(incoming.average_speed)
            activity.elevation_gain = current_elevation_gain
            activity.summary_polyline = (
                incoming.map and incoming.map.summary_polyline or ""
            )
            activity.source = source
            # strava's pick, from a source that has one; picking none clears it
            if hasattr(incoming, "bike_id"):
                activity.bike_id = incoming.bike_id
    except Exception as e:
        # None tells callers the activity was not saved
        print(f"\n::warning::failed to save activity {incoming.id}: {e}")
        return None

    return created


def add_missing_columns(engine, model):
    inspector = inspect(engine)
    table_name = model.__tablename__
    columns = {col["name"] for col in inspector.get_columns(table_name)}
    missing_columns = []

    for column in model.__table__.columns:
        if column.name not in columns:
            missing_columns.append(column)
    if missing_columns:
        with engine.connect() as conn:
            for column in missing_columns:
                column_type = str(column.type)
                conn.execute(
                    text(
                        f"ALTER TABLE {table_name} ADD COLUMN {column.name} {column_type}"
                    )
                )


def init_db(db_path):
    engine = create_engine(
        f"sqlite:///{db_path}", connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine)

    # check missing columns
    add_missing_columns(engine, Activity)

    sm = sessionmaker(bind=engine)
    session = sm()
    # apply the changes
    session.commit()
    return session
