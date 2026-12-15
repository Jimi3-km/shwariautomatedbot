"""python vo.py <leadDir>: brief.json "vo" -> vo.mp3 + words.json (free Microsoft neural voices via edge-tts)."""
import asyncio, json, pathlib, sys
import edge_tts

VOICES = {"KE": "en-US-AndrewMultilingualNeural", "US": "en-US-AvaMultilingualNeural", "GB": "en-GB-SoniaNeural"}

async def main(lead):
    brief = json.loads((lead / "brief.json").read_text(encoding="utf-8"))
    voice = brief.get("voice") or VOICES.get(brief.get("country", "KE"), VOICES["KE"])
    words = []
    with open(lead / "vo.mp3", "wb") as out:
        async for c in edge_tts.Communicate(brief["vo"], voice, rate="+4%", boundary="WordBoundary").stream():
            if c["type"] == "audio":
                out.write(c["data"])
            elif c["type"] == "WordBoundary":
                words.append({"w": c["text"], "s": round(c["offset"] / 1e7 + 0.3, 2), "e": round((c["offset"] + c["duration"]) / 1e7 + 0.3, 2)})
    (lead / "words.json").write_text(json.dumps(words), encoding="utf-8")

asyncio.run(main(pathlib.Path(sys.argv[1])))
