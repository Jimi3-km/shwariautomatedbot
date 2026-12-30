"""reel_batch.py <name> <YYYY-MM-DD ...>: pack finished reels + jobs.json into upload/<name>.bin"""
import json, os, sys, datetime, pack, reels
CTA = ["Comment SAMPLE for a free 15-second sample ad.", "Book a free 20-minute setup call: ai.tryavora.space/b/shwari", "Start free: ai.tryavora.space"]
def job(day):
    k = f"{day}-reel"; r = reels.REELS[k]; n = datetime.date.fromisoformat(day).toordinal()
    if r.get("viral"):      # one goal, one action; a keyword goes in the first line
        lead = "Comment SAMPLE for a free 15-second ad for your shop.\n\n" if r["goal"] == "lead" else ""
        ask = {"save": "Save this so you can find it when you need it.", "share": "Send it to someone who needs it.", "follow": "Follow for one of these every day.", "lead": "We will reply to you with the next step."}[r["goal"]]
        return {"key": k, "at": f"{day}T18:00", "about": f"Daily reel: {r['title']}", "files": [f"{k}.mp4"], "caption": f"{lead}{r['caption']}\n\n{ask}\n\nAI-generated visuals and voice."}
    return {"key": k, "at": f"{day}T18:00", "about": f"Daily reel: {r['title']}", "files": [f"{k}.mp4"],
            "caption": f"{r['caption']}\n\n{CTA[n % 3]}\n\nAI-generated visuals and voice."}
if __name__ == "__main__":
    name, days = sys.argv[1], sys.argv[2:]; os.makedirs("upload/r", exist_ok=True)
    json.dump([job(d) for d in days], open("upload/r/jobs.json", "w", encoding="utf-8"), ensure_ascii=False)
    n = pack.pack(["upload/r/jobs.json"] + [f"out/{d}-reel.mp4" for d in days], f"upload/{name}.bin")
    assert n < 10e6, n; print(name, n, days)
