/* 03 sales: the answer is pulled out of the owner's catalogue and into the chat. */
{
  const s = scene("sales", W[26] - 0.12, null, { g: "light" }), g = grp(s);
  say([[26, 27, 28], [29, 30, [31, "k"]], [32, 33, 34, 35, 36]]);
  const L = listCard(g, CX, 890, 880, [                         /* rows 108 tall from y 760 */
    { icon: ico("tag", 34), title: "Blue print dress", sub: "Sizes S to XL", right: `<span style="font:700 34px Inter;color:${TH().ink}">KSh 2,800</span>` },
    { icon: ico("tag", 34), title: "Red wrap skirt", sub: "Sizes S to L", right: `<span style="font:700 34px Inter;color:${TH().ink}">KSh 1,900</span>` } ], { head: "Your catalogue", rowH: 108 });
  tag(L.el || g, L.el ? 780 : 870, L.el ? 46 : 760, "Example", null, { fs: 22 });
  L.enter(W[26] - 0.05, 0.08); L.focus(1, W[28] - 0.05); L.focus(0, W[30] - 0.05);
  const c = card(g, CX, 1340, 880, 400);                        /* left 100, top 1140 */
  fly(c, W[27] - 0.1, { dy: 320, rot: 3, z: 160, s: 0.9, d: 0.6 });
  const q = mk(c, "abs", `left:40px;top:40px;padding:20px 28px;border-radius:26px;border-bottom-left-radius:8px;background:#f1eefc;color:${TH().ink};font:600 32px Inter;white-space:nowrap`, "How much is this?"); rise(q, W[27] + 0.1, { y: 16, sfx: "pop", gain: -8 });
  link(g, [[930, 830], [965, 830], [965, 1290], [925, 1290]], W[31] - 0.05, { d: 0.4 });
  const a = mk(c, "abs", `right:40px;top:140px;width:640px;box-sizing:border-box;padding:26px 32px;border-radius:30px;border-bottom-right-radius:10px;background:${ORANGE};color:#fff;font:600 36px/1.35 Inter;letter-spacing:-0.015em`);
  mk(a, "", "font:600 24px Inter;opacity:.8;margin-bottom:8px", "Sales agent"); const line = mk(a, "", "min-height:98px");
  rise(a, W[32] - 0.05, { y: 24, sfx: "pop" }); typeInto(line, "The blue print dress is KSh 2,800. Which size would you like?", W[32] + 0.1, 1.0);
  cam(W[29], { y: 40, ry: 4 }, 0.8); cam(W[32] - 0.1, { y: -90, z: 60, ry: -3 }, 0.9);
}
{
  const s = scene("order", W[37] - 0.06, null), g = grp(s);
  say([[[37, "k"], 38, 39], [40, 41, 42]]);
  const q = mk(g, "abs", `left:110px;top:700px;padding:26px 34px;border-radius:32px;border-bottom-left-radius:10px;background:${ORANGE};color:#fff;font:600 40px Inter;letter-spacing:-0.02em;white-space:nowrap`, "Medium please, two of them");
  fly(q, W[37] - 0.05, { dx: -300, dy: 0, rot: -6, z: 200, d: 0.5, land: "pop" });
  const c = card(g, CX, 1180, 860, 620);                       /* left 110, top 870 */
  txt(c, 46, 40, "New order", "font:700 42px Inter;letter-spacing:-0.025em"); tag(c, 740, 64, "Example", null, { fs: 22 });
  mk(c, "abs", `left:40px;right:40px;top:120px;height:2px;background:${TH().line}`);
  [["Item", "Blue print dress"], ["Size", "Medium"], ["Quantity", "2"], ["Total", "KSh 5,600"]].forEach(([k, v], i) => { const y = 152 + i * 108, at = W[38] - 0.05 + i * 0.27;
    sub(c, 48, y + 14, k, "font-size:30px"); const r = txtR(c, 90, y + 8, "", "font:700 38px Inter;letter-spacing:-0.02em");
    typeInto(r, v, at, 0.24, { gain: -12 }); const t = tick(c, 806, y + 30, 40, ORANGE); pop(t, at + 0.26, { sfx: "tick", gain: -8, from: 0.4 }); });
  cam(W[38], { z: 80, ry: -4, y: -20 }, 1.0);
}
