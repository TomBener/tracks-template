import datetime
import os
import sys

import arrow
import stravalib
from config import MAPPING_TYPE
from sqlalchemy import func

from polyline_processor import filter_out
from route_gaps import gap_indices

from .db import Activity, init_db, update_or_create_activity

# stravalib 0.10.x predates strava's `sport_type` and drops unknown keys while
# deserialising, so Badminton / TableTennis / ... would all arrive as "Workout".
if not hasattr(stravalib.model.Activity, "sport_type"):
    from stravalib.attributes import DETAILED, SUMMARY, Attribute

    stravalib.model.Activity.sport_type = Attribute(str, (SUMMARY, DETAILED))

# any non-empty string (even "False") used to count as true
IGNORE_BEFORE_SAVING = os.getenv("IGNORE_BEFORE_SAVING", "").lower() in ("true", "1")


class Generator:
    def __init__(self, db_path):
        self.client = stravalib.Client()
        self.session = init_db(db_path)

        self.client_id = ""
        self.client_secret = ""
        self.refresh_token = ""
        self.only_run = False

    def set_strava_config(self, client_id, client_secret, refresh_token):
        self.client_id = client_id
        self.client_secret = client_secret
        self.refresh_token = refresh_token

    def check_access(self):
        response = self.client.refresh_access_token(
            client_id=self.client_id,
            client_secret=self.client_secret,
            refresh_token=self.refresh_token,
        )
        # Update the authdata object
        self.access_token = response["access_token"]
        self.refresh_token = response["refresh_token"]

        self.client.access_token = response["access_token"]
        print("Access ok")

    def sync(self, force):
        """
        Sync activities means sync from strava
        TODO, better name later
        """
        self.check_access()

        print("Start syncing")
        if force:
            filters = {"before": datetime.datetime.now(datetime.timezone.utc)}
        else:
            last_activity = self.session.query(func.max(Activity.start_date)).scalar()
            if last_activity:
                last_activity_date = arrow.get(last_activity)
                last_activity_date = last_activity_date.shift(days=-7)
                filters = {"after": last_activity_date.datetime}
            else:
                filters = {"before": datetime.datetime.now(datetime.timezone.utc)}

        fetched = 0
        failed = []
        for activity in self.client.get_activities(**filters):
            if self.only_run and activity.type != "Run":
                continue
            if IGNORE_BEFORE_SAVING:
                if activity.map and activity.map.summary_polyline:
                    activity.map.summary_polyline = filter_out(
                        activity.map.summary_polyline
                    )
            activity.source = "strava"
            #  strava use total_elevation_gain as elevation_gain
            activity.elevation_gain = activity.total_elevation_gain
            created = update_or_create_activity(self.session, activity)
            if created is None:
                failed.append(activity.id)
            elif created:
                sys.stdout.write("+")
            else:
                sys.stdout.write(".")
            sys.stdout.flush()
            fetched += 1
        self.session.commit()

        # a failed activity older than the 7-day re-sync window is never
        # fetched again, so make failures visible (annotations in Actions);
        # only fail the run when nothing could be saved at all
        if failed:
            print(
                f"\n::error::{len(failed)} of {fetched} strava activities failed "
                f"to save: {', '.join(map(str, failed))}"
            )
            if len(failed) == fetched:
                sys.exit(1)

    @staticmethod
    def _output_dict(activity):
        # when the db keeps raw routes, hide the private parts on the way out;
        # filter the dict, not the session-tracked row, so nothing filtered can
        # be flushed back into the db
        out = activity.to_dict()
        if not IGNORE_BEFORE_SAVING:
            out["summary_polyline"] = filter_out(out["summary_polyline"])
        # where the route breaks, in the route as written out
        gaps = gap_indices(out["summary_polyline"], activity.gaps)
        if gaps:
            out["gaps"] = gaps
        # only when a bike was picked on strava; the site infers the rest
        if activity.bike_id:
            out["bike_id"] = activity.bike_id
        return out

    def loadForMapping(self):
        activities = (
            self.session.query(Activity)
            .filter(Activity.type.in_(MAPPING_TYPE))
            .order_by(Activity.start_date_local)
        )
        return [self._output_dict(activity) for activity in activities]
