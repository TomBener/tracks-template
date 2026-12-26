"""The made-up person the demo data is of: where they ride, run and hike,
and the journeys they made. Nothing here is anyone's real record: the
routes are drawn along real roads by a router (fetch.py), the days, speeds
and heart rates are made up (generate.py).

They live in 北京, grew up in 青岛, ride a road bike at weekends, run in
the parks near home on weekdays, and travel a few times a year.
"""

# where they live, in 北京: [lat, lon] (WGS-84, as everywhere here)
HOME = (39.9765, 116.4010)
# their parents', in 青岛
QINGDAO = (36.0620, 120.3800)

RIDE, RUN, HIKE, WALK = "Ride", "Run", "Hike", "Walk"
# BRouter's profiles: a road bike, a touring bike, on foot
ROAD, TOUR, FOOT = "fastbike", "trekking", "hiking-mountain"


def route(name, sport, profile, via, back=False, **more):
    """A route by the points it goes through, each a [lat, lon] or a name
    OpenStreetMap knows; `back` rides or walks it out and back."""
    return {
        "name": name,
        "sport": sport,
        "profile": profile,
        "via": via,
        "back": back,
        **more,
    }


# the tables below are kept a row a line
# fmt: off
ROUTES = {
    # --- 北京: runs in the parks
    "aosen5": route("奥森南园", RUN, FOOT, [(40.0085, 116.3905), (40.0160, 116.3880), (40.0180, 116.3960), (40.0110, 116.3990), (40.0085, 116.3905)]),
    "aosen10": route("奥森南北园", RUN, FOOT, [(40.0085, 116.3905), (40.0160, 116.3880), (40.0265, 116.3880), (40.0340, 116.3900), (40.0330, 116.3990), (40.0265, 116.3990), (40.0180, 116.3960), (40.0110, 116.3990), (40.0085, 116.3905)]),
    "tucheng": route("元大都遗址公园", RUN, FOOT, [HOME, (39.9762, 116.3830), (39.9760, 116.3650)], back=True),
    "chaoyang": route("朝阳公园", RUN, FOOT, [(39.9440, 116.4750), (39.9520, 116.4800), (39.9500, 116.4870), (39.9390, 116.4830), (39.9440, 116.4750)]),
    "houhai": route("什刹海", RUN, FOOT, [(39.9400, 116.3830), (39.9480, 116.3800), (39.9440, 116.3930), (39.9360, 116.3890), (39.9400, 116.3830)]),
    # --- 北京: rides from home
    "miaofeng": route("妙峰山", RIDE, ROAD, [HOME, (39.9710, 116.0900), (40.0640, 116.0400)], back=True),
    "shisanling": route("十三陵水库", RIDE, ROAD, [HOME, (40.1480, 116.2880), (40.2530, 116.2620), (40.2950, 116.2230)], back=True),
    "wenyuhe": route("温榆河", RIDE, ROAD, [HOME, (40.0500, 116.4200), (40.0900, 116.4500), (40.0650, 116.5200), (40.0200, 116.5500), (39.9900, 116.4800), HOME]),
    "tongzhou": route("大运河森林公园", RIDE, ROAD, [HOME, (39.9080, 116.6600), (39.9300, 116.7300)], back=True),
    "changan": route("长安街", RIDE, ROAD, [HOME, (39.9400, 116.3930), (39.9075, 116.3975), (39.9080, 116.4350), (39.9400, 116.4340), HOME]),
    "xiangshan": route("香山八大处", RIDE, ROAD, [HOME, (39.9990, 116.2750), (39.9900, 116.1950), (39.9560, 116.1840), (39.9300, 116.2600), HOME]),
    "tanzhe": route("潭柘寺", RIDE, ROAD, [HOME, (39.8690, 116.0830), (39.9040, 116.0310)], back=True),
    "chaobai": route("潮白河", RIDE, ROAD, [HOME, (40.1300, 116.6500), (40.1200, 116.7300)], back=True),
    "aoti": route("奥体中心", RIDE, ROAD, [HOME, (39.9930, 116.3830), (40.0020, 116.3970), (39.9900, 116.4050), HOME]),
    # --- 北京: hikes in the western hills
    "xiangshan_hike": route("香山", HIKE, FOOT, [(39.9905, 116.1960), (39.9860, 116.1790)], back=True),
    "baiwang": route("百望山", HIKE, FOOT, [(40.0330, 116.2540), (40.0300, 116.2420)], back=True),
    "yangtai": route("凤凰岭到阳台山", HIKE, FOOT, [(40.1060, 116.1010), (40.0730, 116.0930)], back=True),
    "mutianyu": route("慕田峪长城", HIKE, FOOT, [(40.4310, 116.5640), (40.4400, 116.5600), (40.4480, 116.5530)]),
    # --- 青岛, at their parents'
    "badaguan": route("八大关", RUN, FOOT, [(36.0535, 120.3340), (36.0490, 120.3550), (36.0480, 120.3720)], back=True),
    "laoshan_ride": route("崂山海岸", RIDE, ROAD, [QINGDAO, (36.0930, 120.4750), "沙子口街道, 青岛", "仰口, 青岛"], back=True),
    "laoshan": route("崂山巨峰", HIKE, FOOT, [(36.2019, 120.6176), "崂山巨峰"], back=True),
    # --- on journeys
    "xian_walk": route("钟鼓楼到永宁门", WALK, FOOT, [(34.2610, 108.9470), (34.2622, 108.9415), (34.2660, 108.9410), (34.2513, 108.9470)]),
    "huashan": route("华山", HIKE, FOOT, [(34.5290, 110.0830), (34.4940, 110.0820)], back=True),
    "jinjihu": route("金鸡湖", RUN, FOOT, [(31.3225, 120.6775), (31.3000, 120.6830)], back=True),
    "qinghai1": route("青海湖环湖 D1", RIDE, TOUR, ["西海镇, 海晏县", "江西沟镇, 共和县"]),
    "qinghai2": route("青海湖环湖 D2", RIDE, TOUR, ["江西沟镇, 共和县", "黑马河镇, 共和县", "石乃亥镇, 共和县"]),
    "qinghai3": route("青海湖环湖 D3", RIDE, TOUR, ["石乃亥镇, 共和县", "泉吉乡, 刚察县", "刚察县"]),
    "qinghai4": route("青海湖环湖 D4", RIDE, TOUR, ["刚察县", "西海镇, 海晏县"]),
    "kokyo": route("皇居", RUN, FOOT, [(35.6812, 139.7610), (35.6905, 139.7560), (35.6900, 139.7440), (35.6800, 139.7450), (35.6760, 139.7530), (35.6812, 139.7610)]),
    "tokyo_walk": route("上野到浅草", WALK, FOOT, [(35.7138, 139.7773), (35.7148, 139.7967), (35.7101, 139.8107)]),
    "fushimi": route("伏见稻荷", HIKE, FOOT, [(34.9671, 135.7727), (34.9672, 135.7847)], back=True),
    "kyoto_walk": route("清水寺到鸭川", WALK, FOOT, [(34.9949, 135.7850), (35.0037, 135.7780), (35.0100, 135.7710)]),
    "gulangyu": route("鼓浪屿", WALK, FOOT, [(24.4490, 118.0700), (24.4420, 118.0610), (24.4390, 118.0680), (24.4450, 118.0730), (24.4490, 118.0700)]),
    "huandao": route("厦门环岛路", RUN, FOOT, [(24.4370, 118.1000), (24.4380, 118.1500)], back=True),
    "gornergrat": route("Gornergrat", HIKE, FOOT, [(46.0240, 7.7480), (45.9960, 7.7700), (45.9830, 7.7850)]),
    "seine": route("塞纳河", RUN, FOOT, [(48.8530, 2.3499), (48.8606, 2.3376), (48.8584, 2.2945)], back=True),
    "marathon": route("上海马拉松", RUN, FOOT, metres=42195, via=[(31.2400, 121.4900), (31.2330, 121.4700), (31.2250, 121.4450), (31.2000, 121.4350), (31.1700, 121.4400), (31.1450, 121.4500), (31.1500, 121.4750), (31.1850, 121.4650), (31.2050, 121.4800), (31.1830, 121.4380)]),
    "hainan1": route("环海南岛 D1", RIDE, TOUR, ["海口市", "文昌市"]),
    "hainan2": route("环海南岛 D2", RIDE, TOUR, ["文昌市", "博鳌镇"]),
    "hainan3": route("环海南岛 D3", RIDE, TOUR, ["博鳌镇", "万宁市"]),
    "hainan4": route("环海南岛 D4", RIDE, TOUR, ["万宁市", "陵水黎族自治县"]),
    "hainan5": route("环海南岛 D5", RIDE, TOUR, ["陵水黎族自治县", "三亚市"]),
    "goldengate": route("Golden Gate Bridge", RIDE, TOUR, [(37.8080, -122.4177), (37.8080, -122.4750), (37.8324, -122.4795), (37.8560, -122.4790)]),
    "embarcadero": route("Embarcadero", RUN, FOOT, [(37.7955, -122.3937), (37.8087, -122.4098), (37.8065, -122.4320)], back=True),
    "seattle_walk": route("Pike Place to Kerry Park", WALK, FOOT, [(47.6097, -122.3422), (47.6205, -122.3493), (47.6295, -122.3600)]),
    "seawall": route("Stanley Park Seawall", RUN, FOOT, [(49.2950, -123.1360), (49.3010, -123.1180), (49.3130, -123.1420), (49.2990, -123.1560), (49.2900, -123.1460), (49.2950, -123.1360)]),
    "yulong": route("遇龙河", RIDE, TOUR, [(24.7755, 110.4920), (24.8300, 110.4000), (24.7700, 110.4400), (24.7755, 110.4920)]),
    "huangshan": route("黄山", HIKE, FOOT, [(30.1260, 118.1960), (30.1330, 118.1660), (30.1190, 118.1640), (30.1000, 118.1700)]),
    "barkhor": route("布达拉宫到八廓街", WALK, FOOT, [(29.6540, 91.1170), (29.6590, 91.1130), (29.6600, 91.1210), (29.6530, 91.1320), (29.6540, 91.1170)]),
    "marina": route("Marina Bay", RUN, FOOT, [(1.2868, 103.8545), (1.2816, 103.8636), (1.2806, 103.8710), (1.2890, 103.8700), (1.2905, 103.8590), (1.2868, 103.8545)]),
    "namsan": route("南山", HIKE, FOOT, [(37.5590, 126.9860), (37.5512, 126.9882)], back=True),
    "zhongyang": route("中央大街", WALK, FOOT, [(45.7700, 126.6170), (45.7810, 126.6150), (45.7830, 126.6050), (45.7705, 126.6270)]),
    "yanqing": route("妫水河", RIDE, ROAD, [(40.4540, 115.9850), (40.4170, 115.8500), (40.3780, 115.9000), (40.4540, 115.9850)]),
    "chengdu_walk": route("人民公园到文殊院", WALK, FOOT, [(30.6570, 104.0570), (30.6635, 104.0530), (30.6740, 104.0730)]),
    "ersha": route("二沙岛", RUN, FOOT, [(23.1130, 113.2950), (23.1100, 113.3100), (23.1160, 113.3200)], back=True),
    "bishu": route("避暑山庄", WALK, FOOT, [(40.9860, 117.9390), (41.0050, 117.9300), (40.9960, 117.9450), (40.9860, 117.9390)]),
}

# --- the bikes: the road bike is picked on Strava from the day it came,
# the rides before it were on the old hybrid (generate.py writes both ways
# into src/static/bikes.ts)
BIKES = [
    {"key": "road", "name": "Giant TCR", "id": 12045871, "current": True},
    {"key": "hybrid", "name": "Merida Crossway", "id": None},
]
ROAD_BIKE_FROM = "2023-09-09"

# --- the places of the journeys: id → (label, English name, country, where)
# `where` is a name for OpenStreetMap, a [lat, lon], or "route:<key>:start"
# / "route:<key>:end" for a place a ride or walk of a journey sets out from
# or ends at
PLACES = {
    "北京": ("", "Beijing", "CN", (39.9042, 116.4074)),
    "青岛": ("", "Qingdao", "CN", (36.0671, 120.3826)),
    "天津": ("", "Tianjin", "CN", (39.1255, 117.1902)),
    "西安": ("", "Xi'an", "CN", (34.2658, 108.9541)),
    "华山": ("", "Huashan", "CN", (34.5320, 110.0810)),
    "上海": ("", "Shanghai", "CN", (31.2304, 121.4737)),
    "苏州": ("", "Suzhou", "CN", (31.2990, 120.5853)),
    "杭州": ("", "Hangzhou", "CN", (30.2741, 120.1551)),
    "西宁": ("", "Xining", "CN", (36.6171, 101.7782)),
    "西海镇": ("", "Xihai", "CN", "route:qinghai1:start"),
    "江西沟": ("", "Jiangxigou", "CN", "route:qinghai1:end"),
    "石乃亥": ("石乃亥（鸟岛）", "Shinaihai", "CN", "route:qinghai2:end"),
    "刚察": ("", "Gangcha", "CN", "route:qinghai3:end"),
    "成都": ("", "Chengdu", "CN", (30.6598, 104.0633)),
    "重庆": ("", "Chongqing", "CN", (29.5630, 106.5516)),
    "厦门": ("", "Xiamen", "CN", (24.4798, 118.0894)),
    "鼓浪屿": ("", "Gulangyu", "CN", "route:gulangyu:start"),
    "泉州": ("", "Quanzhou", "CN", (24.8741, 118.6757)),
    "哈尔滨": ("", "Harbin", "CN", (45.8038, 126.5350)),
    "海口": ("", "Haikou", "CN", "route:hainan1:start"),
    "文昌": ("", "Wenchang", "CN", "route:hainan1:end"),
    "博鳌": ("", "Bo'ao", "CN", "route:hainan2:end"),
    "万宁": ("", "Wanning", "CN", "route:hainan3:end"),
    "陵水": ("", "Lingshui", "CN", "route:hainan4:end"),
    "三亚": ("", "Sanya", "CN", "route:hainan5:end"),
    "承德": ("", "Chengde", "CN", (40.9515, 117.9634)),
    "桂林": ("", "Guilin", "CN", (25.2736, 110.2900)),
    "阳朔": ("", "Yangshuo", "CN", (24.7780, 110.4966)),
    "广州": ("", "Guangzhou", "CN", (23.1291, 113.2644)),
    "佛山": ("", "Foshan", "CN", (23.0215, 113.1214)),
    "黄山": ("", "Huangshan", "CN", (29.7147, 118.3375)),
    "拉萨": ("", "Lhasa", "CN", (29.6500, 91.1000)),
    "林芝": ("", "Nyingchi", "CN", (29.6490, 94.3610)),
    "延庆": ("", "Yanqing", "CN", "route:yanqing:start"),
    "Tokyo": ("", "Tokyo", "JP", (35.6812, 139.7671)),
    "Kyoto": ("", "Kyoto", "JP", (35.0116, 135.7681)),
    "Osaka": ("", "Osaka", "JP", (34.6937, 135.5023)),
    "Zurich": ("", "Zurich", "CH", (47.3769, 8.5417)),
    "Zermatt": ("", "Zermatt", "CH", (46.0207, 7.7491)),
    "Geneva": ("", "Geneva", "CH", (46.2044, 6.1432)),
    "Paris": ("", "Paris", "FR", (48.8566, 2.3522)),
    "San Francisco": ("", "San Francisco", "US", "route:goldengate:start"),
    "Sausalito": ("", "Sausalito", "US", "route:goldengate:end"),
    "Seattle": ("", "Seattle", "US", (47.6062, -122.3321)),
    "Vancouver": ("", "Vancouver", "CA", (49.2827, -123.1207)),
    "Seoul": ("", "Seoul", "KR", (37.5665, 126.9780)),
    "Singapore": ("", "Singapore", "SG", (1.2903, 103.8520)),
    "Kuala Lumpur": ("", "Kuala Lumpur", "MY", (3.1390, 101.6869)),
}

# --- names.csv: the English of what legs.csv writes in Chinese, and of the
# cities the places lie in that aren't places themselves
NAMES = {
    "北京南站": "Beijingnan Station",
    "北京西站": "Beijingxi Station",
    "北京北站": "Beijingbei Station",
    "北京朝阳站": "Beijing Chaoyang Station",
    "北京首都 PEK": "Beijing Capital PEK",
    "北京大兴 PKX": "Beijing Daxing PKX",
    "青岛站": "Qingdao Station",
    "青岛北站": "Qingdaobei Station",
    "天津站": "Tianjin Station",
    "西安北站": "Xi'anbei Station",
    "西安咸阳 XIY": "Xi'an Xianyang XIY",
    "华山北站": "Huashanbei Station",
    "上海虹桥 SHA": "Shanghai Hongqiao SHA",
    "上海虹桥站": "Shanghai Hongqiao Station",
    "上海站": "Shanghai Station",
    "苏州站": "Suzhou Station",
    "杭州东站": "Hangzhoudong Station",
    "杭州萧山 HGH": "Hangzhou Xiaoshan HGH",
    "西宁曹家堡 XNN": "Xining Caojiabao XNN",
    "西宁站": "Xining Station",
    "成都天府 TFU": "Chengdu Tianfu TFU",
    "成都东站": "Chengdudong Station",
    "重庆北站": "Chongqingbei Station",
    "重庆江北 CKG": "Chongqing Jiangbei CKG",
    "厦门高崎 XMN": "Xiamen Gaoqi XMN",
    "厦门北站": "Xiamenbei Station",
    "东渡邮轮码头": "Dongdu Cruise Terminal",
    "三丘田码头": "Sanqiutian Pier",
    "泉州站": "Quanzhou Station",
    "泉州晋江 JJN": "Quanzhou Jinjiang JJN",
    "哈尔滨太平 HRB": "Harbin Taiping HRB",
    "哈尔滨西站": "Harbinxi Station",
    "海口美兰 HAK": "Haikou Meilan HAK",
    "三亚凤凰 SYX": "Sanya Phoenix SYX",
    "承德南站": "Chengdenan Station",
    "桂林两江 KWL": "Guilin Liangjiang KWL",
    "桂林北站": "Guilinbei Station",
    "广州南站": "Guangzhounan Station",
    "广州白云 CAN": "Guangzhou Baiyun CAN",
    "西朗站": "Xilang Station",
    "祖庙站": "Zumiao Station",
    "黄山北站": "Huangshanbei Station",
    "拉萨站": "Lhasa Station",
    "拉萨贡嘎 LXA": "Lhasa Gonggar LXA",
    "林芝站": "Nyingchi Station",
    "延庆站": "Yanqing Station",
    "中国国际航空": "Air China",
    "厦门航空": "Xiamen Airlines",
    "全日空": "ANA",
    "瑞士国际航空": "SWISS",
    "美国联合航空": "United",
    "阿拉斯加航空": "Alaska Airlines",
    "加拿大航空": "Air Canada",
    "大韩航空": "Korean Air",
    "新加坡航空": "Singapore Airlines",
    "马来西亚航空": "Malaysia Airlines",
}

# and of the cities the places lie in that are not places themselves
CITY_NAMES = {
    "渭南": "Weinan",
    "海北州": "Haibei",
    "海南州": "Hainan Prefecture",
    "琼海": "Qionghai",
}

PLANE, TRAIN, METRO, ROADS, FERRY, BIKE, FOOTS = "飞机", "火车", "地铁", "汽车", "轮渡", "骑行", "步行"


def leg(date, start, end, mode, time="", arrive="", number="", carrier="", stations=("", ""), arrive_date=""):
    return {
        "date": date, "from": start, "to": end, "mode": mode, "time": time,
        "arrive_date": arrive_date or date, "arrive_time": arrive,
        "number": number, "carrier": carrier,
        "from_station": stations[0], "to_station": stations[1],
    }


def home(journey, out, back, there="G207", here="G186"):
    """Home to 青岛 for the Spring Festival, and back."""
    return {
        journey: [
            leg(out, "北京", "青岛", TRAIN, "08:05", "11:52", there, stations=("北京南站", "青岛北站")),
            leg(back, "青岛", "北京", TRAIN, "14:10", "18:21", here, stations=("青岛站", "北京南站")),
        ]
    }


# --- the journeys, each a list of legs in the order made; a ride or walk
# among them is drawn along the activity of that day (ACTIVITIES below)
JOURNEYS = {
    **home("2023-qingdao", "2023-01-19", "2023-01-28"),
    "2023-huashan": [
        leg("2023-04-04", "北京", "西安", TRAIN, "14:00", "18:22", "G87", stations=("北京西站", "西安北站")),
        leg("2023-04-05", "西安", "华山", TRAIN, "07:38", "08:10", "G2002", stations=("西安北站", "华山北站")),
        leg("2023-04-06", "华山", "西安", TRAIN, "09:12", "09:46", "G1921", stations=("华山北站", "西安北站")),
        leg("2023-04-07", "西安", "北京", PLANE, "16:30", "18:35", "CA1202", "中国国际航空", ("西安咸阳 XIY", "北京首都 PEK")),
    ],
    "2023-jiangnan": [
        leg("2023-04-28", "北京", "上海", PLANE, "18:00", "20:15", "CA1557", "中国国际航空", ("北京首都 PEK", "上海虹桥 SHA")),
        leg("2023-04-30", "上海", "苏州", TRAIN, "09:28", "09:53", "G7006", stations=("上海站", "苏州站")),
        leg("2023-05-01", "苏州", "杭州", TRAIN, "16:05", "17:38", "G7389", stations=("苏州站", "杭州东站")),
        leg("2023-05-03", "杭州", "北京", TRAIN, "13:02", "17:36", "G34", stations=("杭州东站", "北京南站")),
    ],
    "2023-qinghai": [
        leg("2023-07-14", "北京", "西宁", PLANE, "07:40", "10:25", "CA1207", "中国国际航空", ("北京首都 PEK", "西宁曹家堡 XNN")),
        leg("2023-07-15", "西宁", "西海镇", ROADS, "约 10:00"),
        leg("2023-07-16", "西海镇", "江西沟", BIKE),
        leg("2023-07-17", "江西沟", "石乃亥", BIKE),
        leg("2023-07-18", "石乃亥", "刚察", BIKE),
        leg("2023-07-19", "刚察", "西海镇", BIKE),
        leg("2023-07-20", "西海镇", "西宁", ROADS, "约 09:30"),
        leg("2023-07-21", "西宁", "北京", PLANE, "11:20", "13:45", "CA1208", "中国国际航空", ("西宁曹家堡 XNN", "北京首都 PEK")),
    ],
    "2023-japan": [
        leg("2023-09-29", "北京", "Tokyo", PLANE, "08:25", "12:55", "NH962", "全日空", ("北京首都 PEK", "Tokyo Haneda HND")),
        leg("2023-10-02", "Tokyo", "Kyoto", TRAIN, "09:21", "11:33", "Nozomi 215", stations=("Tokyo Station", "Kyoto Station")),
        leg("2023-10-05", "Kyoto", "Osaka", TRAIN, "10:15", "10:44", stations=("Kyoto Station", "Osaka Station")),
        leg("2023-10-06", "Osaka", "北京", PLANE, "14:20", "16:45", "CA162", "中国国际航空", ("Osaka Kansai KIX", "北京首都 PEK")),
    ],
    **home("2024-qingdao", "2024-02-07", "2024-02-16", "G209", "G188"),
    "2024-chengdu": [
        leg("2024-04-03", "北京", "成都", PLANE, "19:10", "22:20", "CA4113", "中国国际航空", ("北京首都 PEK", "成都天府 TFU")),
        leg("2024-04-05", "成都", "重庆", TRAIN, "15:02", "16:17", "G8605", stations=("成都东站", "重庆北站")),
        leg("2024-04-07", "重庆", "北京", PLANE, "15:35", "18:15", "CA1430", "中国国际航空", ("重庆江北 CKG", "北京首都 PEK")),
    ],
    "2024-xiamen": [
        leg("2024-06-07", "北京", "厦门", PLANE, "18:40", "21:35", "MF8118", "厦门航空", ("北京大兴 PKX", "厦门高崎 XMN")),
        leg("2024-06-08", "厦门", "鼓浪屿", FERRY, "08:30", "08:50", stations=("东渡邮轮码头", "三丘田码头")),
        leg("2024-06-08", "鼓浪屿", "鼓浪屿", FOOTS),
        leg("2024-06-08", "鼓浪屿", "厦门", FERRY, "12:40", "13:00", stations=("三丘田码头", "东渡邮轮码头")),
        leg("2024-06-10", "厦门", "泉州", TRAIN, "09:35", "10:08", "D6226", stations=("厦门北站", "泉州站")),
        leg("2024-06-11", "泉州", "北京", PLANE, "13:15", "16:05", "MF8581", "厦门航空", ("泉州晋江 JJN", "北京大兴 PKX")),
    ],
    "2024-alps": [
        leg("2024-08-09", "北京", "Zurich", PLANE, "06:50", "11:35", "LX197", "瑞士国际航空", ("北京首都 PEK", "Zurich ZRH")),
        leg("2024-08-10", "Zurich", "Zermatt", TRAIN, "08:02", "11:14", stations=("Zürich HB", "Zermatt")),
        leg("2024-08-13", "Zermatt", "Geneva", TRAIN, "09:37", "13:29", stations=("Zermatt", "Genève-Cornavin")),
        leg("2024-08-14", "Geneva", "Paris", TRAIN, "14:29", "17:42", "TGV 9774", stations=("Genève-Cornavin", "Paris Gare de Lyon")),
        leg("2024-08-17", "Paris", "北京", PLANE, "20:20", "12:25", "CA934", "中国国际航空", ("Paris Charles de Gaulle CDG", "北京首都 PEK"), arrive_date="2024-08-18"),
    ],
    "2024-tianjin": [
        leg("2024-10-19", "北京", "天津", TRAIN, "09:02", "09:32", "C2011", stations=("北京南站", "天津站")),
        leg("2024-10-19", "天津", "北京", TRAIN, "19:15", "19:45", "C2066", stations=("天津站", "北京南站")),
    ],
    "2024-marathon": [
        leg("2024-11-30", "北京", "上海", TRAIN, "09:00", "13:28", "G1", stations=("北京南站", "上海虹桥站")),
        leg("2024-12-01", "上海", "北京", TRAIN, "17:00", "21:36", "G22", stations=("上海虹桥站", "北京南站")),
    ],
    **home("2025-qingdao", "2025-01-25", "2025-02-04"),
    "2025-harbin": [
        leg("2025-02-21", "北京", "哈尔滨", PLANE, "08:15", "10:20", "CA1621", "中国国际航空", ("北京首都 PEK", "哈尔滨太平 HRB")),
        leg("2025-02-23", "哈尔滨", "北京", TRAIN, "13:25", "18:47", "G902", stations=("哈尔滨西站", "北京朝阳站")),
    ],
    "2025-hainan": [
        leg("2025-04-25", "北京", "海口", PLANE, "13:05", "17:10", "CA1361", "中国国际航空", ("北京首都 PEK", "海口美兰 HAK")),
        leg("2025-04-26", "海口", "文昌", BIKE),
        leg("2025-04-27", "文昌", "博鳌", BIKE),
        leg("2025-04-28", "博鳌", "万宁", BIKE),
        leg("2025-04-29", "万宁", "陵水", BIKE),
        leg("2025-04-30", "陵水", "三亚", BIKE),
        leg("2025-05-02", "三亚", "北京", PLANE, "12:40", "16:35", "CA1346", "中国国际航空", ("三亚凤凰 SYX", "北京首都 PEK")),
    ],
    "2025-west-coast": [
        leg("2025-06-13", "北京", "San Francisco", PLANE, "12:55", "09:20", "UA889", "美国联合航空", ("北京首都 PEK", "San Francisco SFO")),
        leg("2025-06-15", "San Francisco", "Sausalito", BIKE),
        leg("2025-06-15", "Sausalito", "San Francisco", FERRY, "14:10", "14:40", stations=("Sausalito Ferry Terminal", "San Francisco Ferry Building")),
        leg("2025-06-17", "San Francisco", "Seattle", PLANE, "10:05", "12:15", "AS1091", "阿拉斯加航空", ("San Francisco SFO", "Seattle-Tacoma SEA")),
        leg("2025-06-20", "Seattle", "Vancouver", TRAIN, "07:45", "11:45", "Cascades 516", stations=("King Street Station", "Pacific Central Station")),
        leg("2025-06-23", "Vancouver", "北京", PLANE, "12:10", "14:50", "AC29", "加拿大航空", ("Vancouver YVR", "北京首都 PEK"), arrive_date="2025-06-24"),
    ],
    "2025-chengde": [
        leg("2025-08-16", "北京", "承德", TRAIN, "08:10", "09:05", "G3681", stations=("北京朝阳站", "承德南站")),
        leg("2025-08-17", "承德", "北京", TRAIN, "17:22", "18:19", "G3684", stations=("承德南站", "北京朝阳站")),
    ],
    "2025-guilin": [
        leg("2025-10-01", "北京", "桂林", PLANE, "07:30", "10:45", "CA1311", "中国国际航空", ("北京首都 PEK", "桂林两江 KWL")),
        leg("2025-10-02", "桂林", "阳朔", ROADS, "约 09:00"),
        leg("2025-10-04", "阳朔", "桂林", ROADS, "约 08:30"),
        leg("2025-10-04", "桂林", "广州", TRAIN, "11:42", "14:25", "D2987", stations=("桂林北站", "广州南站")),
        leg("2025-10-06", "广州", "佛山", METRO, "约 10:00", stations=("西朗站", "祖庙站")),
        leg("2025-10-06", "佛山", "广州", METRO, "约 16:30", stations=("祖庙站", "西朗站")),
        leg("2025-10-07", "广州", "北京", PLANE, "15:00", "18:10", "CA1310", "中国国际航空", ("广州白云 CAN", "北京首都 PEK")),
    ],
    **home("2026-qingdao", "2026-02-13", "2026-02-23", "G209", "G188"),
    "2026-huangshan": [
        leg("2026-04-03", "北京", "黄山", TRAIN, "08:40", "14:14", "G27", stations=("北京南站", "黄山北站")),
        leg("2026-04-05", "黄山", "杭州", TRAIN, "15:10", "16:38", "G7308", stations=("黄山北站", "杭州东站")),
        leg("2026-04-06", "杭州", "北京", PLANE, "16:05", "18:20", "CA1701", "中国国际航空", ("杭州萧山 HGH", "北京首都 PEK")),
    ],
    "2026-seoul": [
        leg("2026-05-01", "北京", "Seoul", PLANE, "09:25", "12:30", "KE854", "大韩航空", ("北京首都 PEK", "Seoul Incheon ICN")),
        leg("2026-05-04", "Seoul", "北京", PLANE, "15:10", "16:25", "CA138", "中国国际航空", ("Seoul Gimpo GMP", "北京首都 PEK")),
    ],
    "2026-tibet": [
        leg("2026-07-10", "北京", "西宁", PLANE, "07:40", "10:25", "CA1207", "中国国际航空", ("北京首都 PEK", "西宁曹家堡 XNN")),
        leg("2026-07-11", "西宁", "拉萨", TRAIN, "15:05", "12:20", "Z21", stations=("西宁站", "拉萨站"), arrive_date="2026-07-12"),
        leg("2026-07-15", "拉萨", "林芝", TRAIN, "09:20", "12:53", "C881", stations=("拉萨站", "林芝站")),
        leg("2026-07-17", "林芝", "拉萨", TRAIN, "14:30", "18:05", "C886", stations=("林芝站", "拉萨站")),
        leg("2026-07-19", "拉萨", "北京", PLANE, "10:30", "14:35", "CA4126", "中国国际航空", ("拉萨贡嘎 LXA", "北京首都 PEK")),
    ],
    "2026-yanqing": [
        leg("2026-09-12", "北京", "延庆", TRAIN, "07:52", "08:27", "G8811", stations=("北京北站", "延庆站")),
        leg("2026-09-12", "延庆", "延庆", BIKE),
        leg("2026-09-12", "延庆", "北京", TRAIN, "15:40", "16:16", "G8820", stations=("延庆站", "北京北站")),
    ],
    "2026-singapore": [
        leg("2026-10-01", "北京", "Singapore", PLANE, "00:15", "06:30", "SQ801", "新加坡航空", ("北京首都 PEK", "Singapore Changi SIN")),
        leg("2026-10-04", "Singapore", "Kuala Lumpur", ROADS, "约 09:00"),
        leg("2026-10-07", "Kuala Lumpur", "北京", PLANE, "09:25", "15:40", "MH360", "马来西亚航空", ("Kuala Lumpur KUL", "北京大兴 PKX")),
    ],
}

# --- the activities away from home, by day: (day, route, start hour).
# Those of a journey's ride or walk leg are here too. A ± after the route
# rides it backwards.
AWAY = [
    ("2023-04-05", "huashan", 8.9),
    ("2023-04-06", "xian_walk", 15.5),
    ("2023-05-01", "jinjihu", 6.6),
    ("2023-07-16", "qinghai1", 8.2),
    ("2023-07-17", "qinghai2", 8.0),
    ("2023-07-18", "qinghai3", 8.4),
    ("2023-07-19", "qinghai4", 7.9),
    ("2023-09-30", "kokyo", 6.8),
    ("2023-10-01", "tokyo_walk", 14.2),
    ("2023-10-03", "fushimi", 8.3),
    ("2023-10-04", "kyoto_walk", 15.6),
    ("2024-04-04", "chengdu_walk", 10.1),
    ("2024-06-08", "gulangyu", 9.1),
    ("2024-06-09", "huandao", 6.4),
    ("2024-08-11", "gornergrat", 8.6),
    ("2024-08-16", "seine", 7.3),
    ("2024-12-01", "marathon", 7.0),
    ("2025-02-22", "zhongyang", 14.5),
    ("2025-04-26", "hainan1", 8.3),
    ("2025-04-27", "hainan2", 7.6),
    ("2025-04-28", "hainan3", 8.1),
    ("2025-04-29", "hainan4", 8.0),
    ("2025-04-30", "hainan5", 7.4),
    ("2025-06-14", "embarcadero", 7.2),
    ("2025-06-15", "goldengate", 10.3),
    ("2025-06-18", "seattle_walk", 15.1),
    ("2025-06-21", "seawall", 8.0),
    ("2025-08-16", "bishu", 10.6),
    ("2025-10-03", "yulong", 9.2),
    ("2025-10-05", "ersha", 7.1),
    ("2026-04-04", "huangshan", 7.4),
    ("2026-05-02", "namsan", 9.8),
    ("2026-07-13", "barkhor", 16.2),
    ("2026-09-12", "yanqing", 8.8),
    ("2026-10-02", "marina", 6.5),
]

# the hours east of Greenwich of each country's activities (the summer's,
# when the journeys there were made)
UTC_OFFSET = {"CN": 8, "JP": 9, "CH": 2, "FR": 2, "US": -7, "CA": -7, "KR": 9, "SG": 8, "MY": 8}
ROUTE_COUNTRY = {
    "kokyo": "JP", "tokyo_walk": "JP", "fushimi": "JP", "kyoto_walk": "JP",
    "gornergrat": "CH", "seine": "FR", "goldengate": "US", "embarcadero": "US",
    "seattle_walk": "US", "seawall": "CA", "namsan": "KR", "marina": "SG",
}
# fmt: on
