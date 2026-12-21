"""Read-only documentation audit. Python 3.10+, no packages or network required."""
import hashlib
import json
import math
import sys
import zipfile
from collections import Counter
from pathlib import Path

EXPECTED = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"


def check(condition, message):
    if not condition:
        raise SystemExit(message)


path = Path(sys.argv[1])
check(hashlib.sha256(path.read_bytes()).hexdigest() == EXPECTED, "Unexpected archive")
with zipfile.ZipFile(path) as archive:
    restaurants, dishes, intents = [
        json.loads(archive.read(f"twiggy_genie_v1/{name}.json"))
        for name in ("restaurants", "dishes", "intents")
    ]

by_id = {r["id"]: r for r in restaurants}
menu = {d["id"]: d for d in dishes}
check(len(restaurants) == len(by_id) == 120, "Restaurant count")
check(len(dishes) == len(menu) == 3000, "Dish count")
check(Counter(d["restaurant_id"] for d in dishes) == {key: 25 for key in by_id}, "Menu FK")
check(len(intents) == 40 and len({i["text"] for i in intents}) == 13, "Intent coverage")
check(sum(d["jain_friendly"] for d in dishes) == 768, "Jain labels")
check(menu["D0001"]["price"] == 343 and menu["D0002"]["veg_type"] == "nonveg"
      and "peanut" in menu["D0010"]["allergens"], "Demo fixtures")
print("Closed", [r["id"] for r in restaurants if not r["is_open"]])
print("Nonstandard descriptions", [r["id"] for r in restaurants
      if r["description"] != f"{r['cuisine']} favourites in {r['city']}, cooked fresh."])
print("Profile diets", Counter(i["profile"]["diet"] for i in intents))


def arrival(dish, place, lat, lng):
    a, b = map(math.radians, (lat, place["lat"]))
    delta = math.radians(place["lng"] - lng)
    h = math.sin((a-b)/2)**2 + math.cos(a)*math.cos(b)*math.sin(delta/2)**2
    return dish["prep_minutes"] + math.ceil(3 * 12742 * math.asin(math.sqrt(h)))


city = [r for r in restaurants if r["city"] == "Bengaluru"]
centre = [sum(r[k] for r in city)/len(city) for k in ("lat", "lng")]
matches = []
for d in dishes:
    r = by_id[d["restaurant_id"]]
    if (r in city and r["is_open"] and d["veg_type"] == "veg" and d["price"] < 300
            and "peanut" not in d["allergens"] and d["spice_level"] >= 4):
        eta = arrival(d, r, *centre)
        if eta <= 30:
            matches.append((eta, d["id"], d["price"]))
print("City fallback", centre, "Matches", sorted(matches))
check(sorted(matches) == [(19, "D2114", 272), (24, "D2421", 286),
                          (27, "D0618", 272), (27, "D1815", 272)], "Intent 1 changed")
check(not any(r["name"] == "Spice House 7" for r in restaurants), "Intent 6 changed")
check(not any("paneer biryani" in d["name"].lower() and
              by_id[d["restaurant_id"]]["city"] == "Pune" and
              by_id[d["restaurant_id"]]["is_open"] for d in dishes), "Intent 5 changed")
print("Catalogue checks passed. No agent requests were made.")
