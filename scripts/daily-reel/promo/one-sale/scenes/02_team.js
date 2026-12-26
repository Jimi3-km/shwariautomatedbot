/* 02 team: the mark in the middle, six agents wired around it. */
{
  const s = scene("team", W[14] - 0.12, null, { g: "dark" }), g = grp(s);
  say([[14, 15, [16, "k"]], [17, 18, 19, 20, 21], [22, 23, 24, 25]]);
  const hub = card(g, CX, 1100, 250, 250); mk(hub, "abs", `inset:0;${flexc}`, img(LG("shwari.svg"), 150));
  fly(hub, W[14] - 0.02, { dy: -300, rot: -24, z: 420, s: 1.6, d: 0.65, land: "pop", bits: { n: 18, speed: 640 } });
  const A = [["user", "Shwari", "The manager"], ["tag", "Sales", "Answers prices"], ["life-buoy", "Support", "Helps customers"], ["calendar", "Bookings", "Records bookings"], ["shopping-cart", "Orders", "Records orders"], ["megaphone", "Marketing", "Plans your posts"]];
  const at = [W[17], W[18], W[19], W[21], W[23], W[25]];
  A.forEach(([ic, t, sb], i) => { const left = i % 2 === 0, row = Math.floor(i / 2), cx = left ? 240 : 840, cy = 790 + row * 310;
    pop(bx(g, cx, cy, 280, 210, `border-radius:28px;border:2.5px dashed ${TH().faint}`), W[14] + 0.1 + i * 0.05, { sfx: false, from: 0.94 });
    const m = card(g, cx, cy, 280, 210);
    mk(m, "abs", `left:26px;top:26px;width:68px;height:68px;border-radius:18px;background:#26272b;${flexc}`, ico(ic, 38));
    txt(m, 26, 108, t, "font:700 34px Inter;letter-spacing:-0.02em"); sub(m, 26, 154, sb, "font-size:24px");
    fly(m, at[i] - 0.12, { dx: left ? -280 : 280, dy: (row - 1) * 160, rot: left ? -10 : 10, z: 260, s: 0.8, d: 0.55, sfx: i % 2 ? false : "swish" });
    const ex = left ? 380 : 700, hx = left ? 415 : 665, hy = 1100 + (row - 1) * 60, mx = left ? 398 : 682;
    link(g, row === 1 ? [[hx, cy], [ex, cy]] : [[hx, hy], [mx, hy], [mx, cy], [ex, cy]], at[i] - 0.05, { d: 0.3, r: 14 }); });
  cam(W[17] - 0.1, { ry: 5, x: 20 }, 1.0); cam(W[21] - 0.1, { ry: -5, x: -20 }, 1.0); cam(W[25], { ry: 0, x: 0, z: 60 }, 0.8);
}
