"""GLB pişirme: vite dev sunucusu (5179) açıkken çalıştırın. Kullanım: python3 tools/bake/run.py horse|venue OUT_DIR"""
import base64, json, sys, time
from playwright.sync_api import sync_playwright
what, outdir = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    pg = b.new_page()
    logs = []
    pg.on("console", lambda m: logs.append(m.text[:300]))
    pg.goto(f"http://localhost:5179/tools/bake/bake.html?what={what}")
    pg.wait_for_function("window.__out && window.__out.done", timeout=900000)
    o = pg.evaluate("window.__out")
    b.close()
if o.get("error"):
    print("HATA:", o["error"]); print("\n".join(logs[-20:])); sys.exit(1)
data = base64.b64decode(o[what])
name = {"horse": "derbi_at_jokey.glb", "venue": "derbi_hipodrom.glb"}[what]
open(f"{outdir}/{name}", "wb").write(data)
json.dump(o[what + "Meta"], open(f"{outdir}/{name.replace('.glb', '.meta.json')}", "w"), ensure_ascii=False, indent=2)
print(name, len(data) // 1024, "KB")
print(json.dumps(o[what + "Meta"], ensure_ascii=False)[:1500])
