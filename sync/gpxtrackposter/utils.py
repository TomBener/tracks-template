"""Time zone and sport type helpers for loading tracks."""

# Copyright 2016-2019 Florian Pigorsch & Contributors. All rights reserved.
#
# Use of this source code is governed by a MIT-style
# license that can be found in the LICENSE file.

from datetime import datetime

import pytz

try:
    from tzfpy import get_tz

    tf = None
except ImportError:
    # tzfpy is not available, fallback to timezonefinder
    from timezonefinder import TimezoneFinder

    tf = TimezoneFinder()


def parse_datetime_to_local(start_time, end_time, point):
    if not point:
        timezone = "Asia/Shanghai"
    else:
        # just parse the start time, because start/end maybe different
        offset = start_time.utcoffset()
        if offset:
            return start_time + offset, end_time + offset
        lat, lng = point
        try:
            timezone = get_tz(lng=lng, lat=lat)
        except Exception as e:
            # just a little trick when tzfpy support windows will delete this
            print(f"tzfpy error: {e} fallback to timezonefinder")
            lat, lng = point
            timezone = tf.timezone_at(lng=lng, lat=lat)
    tc_offset = datetime.now(pytz.timezone(timezone)).utcoffset()
    return start_time + tc_offset, end_time + tc_offset


def get_normalized_sport_type(sport_type):
    if sport_type == "Run":
        return "running"
    elif sport_type == "Walk":
        return "walking"
    elif sport_type == "Ride":
        return "cycling"
    else:
        return sport_type
