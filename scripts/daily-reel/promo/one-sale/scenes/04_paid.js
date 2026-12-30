/* 04 paid: the claim lands, the agent will not mark it paid, the owner is asked. */
{
  const s = scene("bigone", W[43] - 0.12, null, { g: "dark" }), g = grp(s);
  say([[43, 44, 45, 46, 47]]); say([[48, 49, [50, "k"]]], { fs: 150 });
  const b = mk(g, "abs", `left:130px;top:900px;width:820px;box-sizing:border-box;padding:60px 64px;border-radius:64px;border-bottom-left-radius:16px;background:#4B3BDB;color:#fff;font:800 128px 'Inter Tight';letter-spacing:-0.045em;white-space:nowrap`);
  const dots = mk(b, "", "display:flex;gap:22px;height:150px;align-items:center");
  [0, 1, 2].forEach((i) => { const d = mk(dots, "", "width:44px;height:44px;border-radius:50%;background:#fff"); tl.fromTo(d, { y: 0 }, { y: -26, duration: 0.2, ease: "power2.out", yoyo: true, repeat: 5, immediateRender: false }, W[43] + i * 0.1); });
  tl.set(dots, { display: "none" }, W[48] - 0.05);
  const say2 = mk(b, "", "display:none;height:150px;line-height:150px", "I have paid"); tl.set(say2, { display: "block" }, W[48] - 0.05);
  fly(b, W[43] - 0.05, { dx: -200, dy: 420, rot: -12, z: 300, s: 0.6, d: 0.65, land: "pop" });
  autoSfx(W[48] - 0.05, "impact", -8); bits(g, CX, 1035, W[48], { n: 22, speed: 820 });
  cam(W[48] - 0.1, { z: 190, rz: -2 }, 0.5);
}
{
  const s = scene("claim", W[51] - 0.06, null), g = grp(s);
  say([[51, 52, [53, "H"]], [54, 55, 56]]); say([[57, 58, 59], [60, [61, "k"]]]);
  const c = card(g, CX, 1060, 880, 620);                       /* left 100, top 750 */
  txt(c, 48, 44, "Payment claim", "font:700 44px Inter;letter-spacing:-0.025em"); tag(c, 770, 68, "Example", null, { fs: 22 });
  mk(c, "abs", `left:40px;right:40px;top:126px;height:2px;background:${TH().line}`);
  const amt = txt(c, 48, 166, "", "font:800 128px 'Inter Tight';letter-spacing:-0.05em;line-height:1.08em"); roll(amt, 5600, W[51], 0.7, { prefix: "KSh " });
  sub(c, 50, 326, "The customer says they paid", "font-size:32px");
  const pd = mk(c, "abs", `left:48px;top:410px;width:300px;height:104px;border-radius:24px;border:3px dashed ${TH().faint};${flexc};font:700 42px Inter;color:${TH().sub}`, "Paid");
  pop(pd, W[52], { sfx: false }); strike(c, 66, 494, 330, 428, W[53] + 0.05);
  tl.to(pd, { opacity: 0.45, duration: 0.2 }, W[54]);
  const w = mk(g, "abs", `left:490px;top:1160px;width:440px;height:104px;border-radius:24px;background:${ORANGE};${flexc};gap:16px;font:700 34px Inter;color:#14151F`, "Waiting for you");
  fly(w, W[57] - 0.08, { dx: 320, dy: 260, rot: 12, z: 300, d: 0.6, land: "ding", bits: true });
  ring(c, 40, 150, 800, 230, W[61] - 0.2, { r: 26 });
  cam(W[53], { x: 70, z: 90, ry: 5 }, 0.6); cam(W[57] - 0.1, { x: -60, z: 60, ry: -5 }, 0.8);
}
