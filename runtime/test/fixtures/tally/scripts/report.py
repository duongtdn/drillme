import json


def summarize(counts):
    total = sum(counts.values())
    top = max(counts, key=counts.get) if counts else None
    return {"total": total, "top": top}


if __name__ == "__main__":
    print(json.dumps(summarize({"signup": 3, "login": 9})))
