import os
from collections import namedtuple

# getting content root directory
current = os.path.dirname(os.path.realpath(__file__))
parent = os.path.dirname(current)

SQL_FILE = os.path.join(parent, "sync", "data.db")
JSON_FILE = os.path.join(parent, "src", "static", "activities.json")
# one thinned copy of each activity's streams, fetched by the site on demand
STREAMS_DIR = os.path.join(parent, "public", "streams")

start_point = namedtuple("start_point", "lat lon")
activity_map = namedtuple("polyline", "summary_polyline")

# add more type here
TYPE_DICT = {
    "running": "Run",
    "RUN": "Run",
    "Run": "Run",
    "track_running": "Run",
    "trail_running": "Trail Run",
    "cycling": "Ride",
    "CYCLING": "Ride",
    "Ride": "Ride",
    # an e-bike is not a ride of one's own: its speed stays out of the records
    "EBikeRide": "EBikeRide",
    "E-Bike": "EBikeRide",
    "road_biking": "Ride",
    "Road Bike": "Ride",
    "Mountain Bike": "Ride",
    "VirtualRide": "VirtualRide",
    "indoor_cycling": "Indoor Ride",
    "Indoor Bike": "Indoor Ride",
    "Indoor Ride": "Indoor Ride",
    # indoor running: strava sends VirtualRun (zwift/peloton), garmin a typeKey
    "VirtualRun": "Treadmill Run",
    "treadmill_running": "Treadmill Run",
    "indoor_running": "Treadmill Run",
    "Treadmill Run": "Treadmill Run",
    # a walk and a hike are two types, as on strava and on the watch that
    # recorded them: which of the two is picked when the workout starts
    "walking": "Walk",
    "hiking": "Hike",
    "Walk": "Walk",
    "Hike": "Hike",
    "Swim": "Swim",
    "swimming": "Swim",
    "Pool Swim": "Swim",
    "Open Water": "Swim",
    "rowing": "Rowing",
    "RoadTrip": "RoadTrip",
    "flight": "Flight",
    "kayaking": "Kayaking",
    "Snowboard": "Snowboard",
    "resort_skiing_snowboarding_ws": "Ski",  # garmin
    "AlpineSki": "Ski",  # strava
    "Ski": "Ski",
    "BackcountrySki": "BackcountrySki",
    # indoor / no-GPS sports (strava sport_type -> our type)
    "Workout": "Workout",
    "WeightTraining": "Weight Training",
    "Badminton": "Badminton",
    "TableTennis": "Table Tennis",
    "Tennis": "Tennis",
    "Pickleball": "Pickleball",
    "Squash": "Squash",
    "Basketball": "Basketball",
    "Soccer": "Soccer",
    "Yoga": "Yoga",
    "Pilates": "Yoga",
    "HighIntensityIntervalTraining": "HIIT",
    "Crossfit": "HIIT",
    "Elliptical": "Elliptical",
    "StairStepper": "Elliptical",
}

# types that never carry a GPS route; shown as a stat card instead of a map
INDOOR_TYPES = [
    "Indoor Ride",
    "Treadmill Run",
    "Workout",
    "Weight Training",
    "Badminton",
    "Table Tennis",
    "Tennis",
    "Pickleball",
    "Squash",
    "Basketball",
    "Soccer",
    "Yoga",
    "HIIT",
    "Elliptical",
]

# strava has no indoor sport_type for these: a treadmill run is a plain `Run`
# and a turbo-trainer session a plain `Ride`, both with `trainer` set.
TRAINER_TYPE_DICT = {
    "Run": "Treadmill Run",
    "Ride": "Indoor Ride",
}

MAPPING_TYPE = [
    "Walk",
    "Hike",
    "Ride",
    "EBikeRide",
    "VirtualRide",
    "Rowing",
    "Run",
    "Trail Run",
    "Swim",
    "RoadTrip",
    "Kayaking",
    "Snowboard",
    "Ski",
    "BackcountrySki",
] + INDOOR_TYPES
