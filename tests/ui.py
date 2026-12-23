import pathlib, threading, functools, http.server
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
handler.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{srv.server_port}/"
out = pathlib.Path.home() / ".tmp"

def scores(pg):
    return pg.locator(".seat .score").all_inner_texts()

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844})
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
    pg.goto(url)

    # Hong Kong: player 1 wins by discard from player 3 with 3 faan -> 8
    pg.click("#add")
    pg.click("[data-set=discarder][data-val='2']")
    pg.click("[data-toggle=pattern][data-val='6']")  # all pungs 3
    pg.screenshot(path=str(out / "mj-hk-dialog.png"))
    pg.click("[data-act=save]")
    assert scores(pg) == ["8", "0", "-8", "0"], scores(pg)

    # below the minimum
    pg.click("#add")
    assert pg.locator("[data-act=save]").is_disabled()
    # self-draw adds 1 faan automatically; still below minimum
    pg.click("[data-set=type][data-val=tsumo]")
    assert "1 faan" in pg.locator(".big").inner_text()
    pg.click("[data-act=cancel]")

    # Undo
    pg.click("#undo")
    assert scores(pg) == ["0", "0", "0", "0"]

    # Riichi
    pg.click("[data-mode=ri]")
    assert scores(pg) == ["25,000"] * 4
    pg.click("#add")
    pg.click("[data-set=type][data-val=tsumo]")
    pg.select_option("#han", "3")
    pg.select_option("#fu", "30")
    pg.click("[data-set=winner][data-val='1']")
    pg.click("[data-toggle=riichi][data-val='2']")
    pg.screenshot(path=str(out / "mj-ri-dialog.png"))
    pg.click("[data-act=save]")
    # base 960: dealer(0) 2000, others 1000; riichi stick of p3 (-1000) goes to winner
    assert scores(pg) == ["23,000", "30,000", "23,000", "24,000"], scores(pg)
    assert "South" not in pg.locator("#info").inner_text()
    assert "East 2" in pg.locator("#info").inner_text()  # dealer lost: rotates
    # draw: dealer (seat 1) not tenpai
    pg.click("#draw")
    pg.click("[data-toggle=tenpai][data-val='0']")
    pg.click("[data-act=save]")
    assert scores(pg) == ["26,000", "29,000", "22,000", "23,000"], scores(pg)
    t = pg.locator("#info").inner_text()
    assert "East 3" in t and "honba 1" in t, t
    pg.screenshot(path=str(out / "mj-ri-main.png"))
    pg.click("#undo")
    pg.click("#undo")
    assert scores(pg) == ["25,000"] * 4

    # persists across reload
    pg.click("#add"); pg.click("[data-act=save]"); pg.reload()
    assert pg.locator("[data-mode=ri]").get_attribute("aria-selected") == "true"
    assert scores(pg)[0] != "25,000"

    # null/undefined never shown
    txt = pg.inner_text("body")
    for bad in ("null", "undefined", "NaN", "[object"):
        assert bad not in txt, bad
    # settings dialog
    pg.click("[data-mode=hk]")
    pg.click("#menu")
    pg.select_option("#s-limit", "5")
    pg.screenshot(path=str(out / "mj-menu.png"))
    pg.click("#menu-close")
    assert "limit <b>5</b>" in pg.inner_html("#info")
    assert pg.evaluate("document.documentElement.scrollHeight <= innerHeight")
    assert not errors, errors
    b.close()
print("ui ok")
