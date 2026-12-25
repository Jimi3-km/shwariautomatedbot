/* 01 hook: a customer's question lands on a busy shop's phone, and waits. */
mark("shwari.svg", "Shwari");
{
  const s = scene("ping", 0, null, { g: "light" }), g = grp(s);
  say([[0, 1, 2, 3, 4], [5, [6, "H"], 7, 8]], { home: WE[8] - 0.05 });
  const c = card(g, CX, 1080, 860, 700);                       /* left 110, top 730 */
  const av = avatar(c, 84, 84, 76, "A"); pop(av, 0.12, { sfx: false });
  txt(c, 144, 46, "New customer", "font:700 36px Inter;letter-spacing:-0.02em"); sub(c, 146, 94, "Web chat", "font-size:26px");
  mk(c, "abs", `left:40px;right:40px;top:156px;height:2px;background:${TH().line}`);
  tag(c, 740, 84, "Example", null, { fs: 22 });
  const photo = mk(c, "abs", `left:50px;top:190px;width:250px;height:250px;border-radius:26px;background:#ece9fb;${flexc}`, ico("tag", 110));
  fly(photo, 0.18, { dx: -320, dy: 180, rot: -20, z: 300, d: 0.6, land: "pop" });
  sub(c, 330, 292, "Blue print dress", "font-size:30px");
  const q = mk(g, "abs", `left:160px;top:1200px;padding:30px 40px;border-radius:36px;border-bottom-left-radius:10px;background:${ORANGE};color:#fff;font:700 52px Inter;letter-spacing:-0.03em;white-space:nowrap`, "How much is this?");
  fly(q, W[5] - 0.12, { dx: -160, dy: 380, rot: -10, z: 340, s: 0.7, d: 0.6, land: "pop", bits: { n: 14, speed: 560 } });
  cam(W[5] - 0.15, { z: 110, y: -50, ry: 4 }, 0.8);
}
{
  const s = scene("wait", W[9] - 0.06, null), g = grp(s);
  say([[9, [10, "k"], 11, 12, 13]]);
  const c = card(g, CX, 1080, 860, 640);                       /* left 110, top 760 */
  txt(c, 50, 44, "Unread", "font:700 40px Inter;letter-spacing:-0.02em"); tag(c, 740, 66, "Example", null, { fs: 22 });
  const n = txt(c, 50, 120, "", "font:800 210px 'Inter Tight';letter-spacing:-0.05em;line-height:1.08em"); roll(n, 47, W[9], 1.25, { from: 1 });
  sub(c, 330, 250, "minutes waiting", "font-size:36px");
  ["How much is this?", "Hello?", "Are you there?"].forEach((t, i) => { const at = W[9] + 0.05 + i * 0.36;
    const b = mk(g, "abs", `left:160px;top:${1128 + i * 84}px;padding:16px 26px;border-radius:24px;border-bottom-left-radius:8px;background:#f1eefc;color:${TH().ink};font:600 30px Inter;white-space:nowrap`, t);
    fly(b, at, { dx: -240, dy: 60, rot: -5, z: 160, d: 0.45, sfx: "pop", gain: -8 }); });
  cam(W[10], { z: 70, ry: -4 }, 1.0);
}
