/* 05 verify: the owner presses Verify, the PDF receipt goes out. Then: take over, and the last line. */
{
  const s = scene("verify", W[62] - 0.12, null, { g: "light" }), g = grp(s);
  say([[62, [63, "k"], 64, 65, 66], [67, 68, 69, 70, 71]]);
  const c = card(g, CX, 800, 880, 230);                        /* left 100, top 685 */
  txt(c, 48, 52, "KSh 5,600", "font:800 60px 'Inter Tight';letter-spacing:-0.04em"); sub(c, 50, 134, "Payment claim", "font-size:30px");
  const b = button(c, 560, 62, 270, 106, "Verify", { col: ORANGE, ink: "#fff" });
  const cu = cursor(g, 940, 1080, W[62] - 0.1); cu.to(800, 805, W[62], 0.34); cu.click(W[63] + 0.12); b.press(W[63] + 0.12, "Verified"); bits(g, 795, 800, W[63] + 0.16, { n: 18, speed: 620 });
  link(g, [[540, 915], [540, 1000]], W[64], { d: 0.25 });
  const r = card(g, CX, 1280, 620, 550);                       /* left 230, top 1005 */
  mk(r, "abs", "left:44px;top:40px", img(LG("shwari.svg"), 1)); mk(r, "abs", `left:44px;top:42px;width:76px;height:76px;border-radius:20px;background:#ece9fb;${flexc}`, ico("store", 42));
  txt(r, 140, 46, "Your shop", "font:700 34px Inter"); sub(r, 140, 90, "Receipt", "font-size:26px"); tag(r, 516, 76, "Example", null, { fs: 20 });
  mk(r, "abs", `left:40px;right:40px;top:148px;height:2px;background:${TH().line}`);
  [["Blue print dress x 2", "KSh 5,600"], ["Total paid", "KSh 5,600"]].forEach(([k, v], i) => { const y = 184 + i * 76; const a = sub(r, 44, y, k, "font-size:28px"), d = txtR(r, 44, y - 2, v, "font:700 30px Inter"); rise(a, W[67] + i * 0.18, { y: 14, sfx: "tick", gain: -10 }); rise(d, W[67] + 0.06 + i * 0.18, { y: 14, sfx: false }); });
  const st = mk(r, "abs", `left:150px;top:372px;width:320px;height:112px;border-radius:24px;border:6px solid ${ORANGE};color:${ORANGE};${flexc};font:800 58px 'Inter Tight';letter-spacing:-0.02em`, "PDF sent"); gsap.set(st, { rotation: -5 });
  pop(st, W[71] - 0.06, { from: 1.7, sfx: "ding", d: 0.3 });
  fly(r, W[66] - 0.14, { dy: 420, rot: -8, z: 320, s: 0.75, d: 0.65, land: "pop" });
  cam(W[66] - 0.15, { y: -120, rx: 3, z: 40 }, 0.9);
}
{
  const s = scene("takeover", W[72] - 0.06, null), g = grp(s);
  say([[72, 73, [74, "k"], [75, "k"]], [76, 77]]);
  const c = card(g, CX, 1080, 880, 700);                       /* left 100, top 730 */
  avatar(c, 84, 84, 76, "A"); txt(c, 144, 62, "New customer", "font:700 36px Inter;letter-spacing:-0.02em"); tag(c, 776, 640, "Example", null, { fs: 22 });
  const b = button(c, 580, 42, 260, 84, "Take over", { col: TH().ink, ink: "#fff" });
  mk(c, "abs", `left:40px;right:40px;top:156px;height:2px;background:${TH().line}`);
  const q = mk(c, "abs", `left:44px;top:200px;padding:22px 30px;border-radius:28px;border-bottom-left-radius:8px;background:#f1eefc;color:${TH().ink};font:600 34px Inter;white-space:nowrap`, "Can I speak to the owner?"); rise(q, W[72], { y: 16, sfx: "pop", gain: -8 });
  const cu = cursor(g, 960, 1100, W[72]); cu.to(810, 820, W[72] + 0.1, 0.36); cu.click(W[74] + 0.04); b.press(W[74] + 0.04, "Return to AI");
  const o = mk(c, "abs", `right:44px;top:340px;width:600px;box-sizing:border-box;padding:28px 34px;border-radius:32px;border-bottom-right-radius:10px;background:${ORANGE};color:#fff;font:600 38px/1.35 Inter`); mk(o, "", "font:600 24px Inter;opacity:.8;margin-bottom:8px", "You"); const l = mk(o, "", "min-height:104px");
  rise(o, W[75], { y: 24, sfx: "pop" }); typeInto(l, "Hi, I'm here. How can I help?", W[75] + 0.08, 0.55);
  cam(W[74] - 0.2, { x: -70, y: 60, z: 100 }, 0.5); cam(W[76], { x: 0, y: -20, z: 50 }, 0.6);
}
{
  const s = scene("end", W[78] - 0.12, null, { g: "dark" }), g = grp(s);
  say([[78, 79, 80, 81, 82]]); say([[83, 84, 85], [[86, "k"], [87, "k"]]], { fs: 118 });
  const m = mk(g, "abs", "left:330px;top:760px;width:420px;height:420px", img(LG("shwari.svg"), 420));
  fly(m, W[78] - 0.05, { dy: -380, rot: -30, z: 420, s: 0.4, d: 0.75, land: "pop", bits: { n: 24, speed: 820 } });
  ["Price", "Order", "Receipt"].forEach((t, i) => { const at = W[79 + i], x = 128 + i * 282, p = mk(g, "abs", `left:${x}px;top:1240px;width:260px;height:92px;border-radius:24px;background:#26272b;${flexc};gap:14px;font:700 32px Inter;color:#f5f6f8`, t);
    fly(p, at - 0.1, { dy: 240, rot: (i - 1) * 9, z: 200, d: 0.5, sfx: "pop", gain: -8 }); });
  const u = mk(g, "abs", `left:190px;top:1390px;width:700px;height:110px;border-radius:55px;background:${ORANGE};color:#14151F;${flexc};font:800 48px 'Inter Tight';letter-spacing:-0.02em`, "ai.tryavora.space"); pop(u, W[86] - 0.05, { sfx: "ding", from: 0.7 });
  const ai = sub(g, 0, 1530, "AI-generated visuals and voice", "width:1080px;text-align:center;font-size:24px"); fade(ai, W[86], { to: 1 });
  cam(W[83], { z: 90, ry: 0 }, 1.0);
}
