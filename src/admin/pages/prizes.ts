// Quà & tỉ lệ: the odds in one sentence, the table of prizes with on/off switches, and the edit drawer.
import { api, type AdminState, type Prize, type Rarity } from '../api';
import { confirmDialog, esc, fmt, icon, openDrawer, PRIZE_ICONS, prizeIconUrl, RARITY, rarityBadge, stockOf, toast } from '../ui';
import { activeSum, balance, sameRates, toPlan, without } from '../rates';
import type { Ctx } from '../main';

const blank = (): Prize => ({
  id: '', name: '', desc: '', icon: 'giftbox', rarity: 'common', rate: 0, quantity: null, dailyLimit: null,
  won: 0, wonToday: 0, voucher: true, extraTurns: 0, active: true, fallback: false,
});

/** "khoảng 1 trong 20.000 lượt" for small rates, "khoảng 98 trong 100 lượt" for big ones. */
function odds(rate: number) {
  if (rate <= 0) return 'không trúng';
  if (rate >= 10) return `khoảng ${fmt(rate)} trong 100 lượt`;
  return `khoảng 1 trong ${fmt(Math.round(100 / rate))} lượt`;
}

/** The same prizes, in the same order, set up the same way (how many were won does not count). */
const sameSetup = (a: Prize[], b: Prize[]) => sameRates(a, b) && a.every((p, i) => (['id', 'name', 'desc', 'icon', 'rarity', 'quantity', 'dailyLimit', 'voucher', 'extraTurns', 'active', 'fallback'] as const).every((k) => p[k] === b[i][k]));

const RATE_RANGE = 'Tỉ lệ phải từ 0 đến 100%.';
const NO_ONE = 'Không có món nào khác đang phát để nhận phần còn lại, nên món này phải là 100%.';

function newId(list: Prize[]) {
  const used = new Set(list.map((p) => p.id));
  let id = '';
  do id = `qua-${Math.random().toString(36).slice(2, 6)}`;
  while (used.has(id));
  return id;
}

export function renderPrizes(view: HTMLElement, ctx: Ctx, params: URLSearchParams) {
  /** What a draw can win right now: paused, finished and today's full prizes give their share to the fallback. */
  const summary = (prizes: Prize[]) => {
    const fb = prizes.find((p) => p.fallback);
    const live = prizes.filter((p) => p.active && !p.fallback && !stockOf(p).out && !stockOf(p).capped);
    const share = Math.min(100, live.reduce((s, p) => s + p.rate, 0));
    const per = share >= 10 || share === 0 ? 100 : share >= 0.5 ? 1000 : 10000;
    const hits = (share / 100) * per;
    const rest = fb ? `“${esc(fb.name)}”` : 'quà dự phòng';
    return `<section class="card odds"><div class="card-body">
      <p>${share === 0 ? `Hiện mọi lượt bốc đều nhận ${rest}.` : `Cứ <b>${fmt(per)} lượt bốc</b> thì khoảng <b>${fmt(hits, hits < 10 ? 1 : 0)} lượt trúng quà</b>, các lượt còn lại nhận ${rest}.`}</p>
      <div class="split" role="img" aria-label="Trúng quà ${fmt(share, 4)}%, ${rest} ${fmt(100 - share, 4)}%"><i style="width:${share}%"></i><i></i></div>
      <div class="legend"><span>Trúng quà ${fmt(share, 4)}%</span><span>${fb ? esc(fb.name) : 'Quà dự phòng'} ${fmt(100 - share, 4)}%</span></div>
    </div></section>`;
  };

  const row = (p: Prize, i: number) => {
    const s = stockOf(p);
    return `<tr class="${p.active ? '' : 'off'}" data-i="${i}">
      <td class="main"><span class="prize"><span class="thumb"><img src="${prizeIconUrl(p.icon)}" alt=""></span>
        <span><b>${esc(p.name)}</b><span class="tags">${rarityBadge(p.rarity)}${p.fallback ? '<span class="badge b-primary">Quà dự phòng</span>' : ''}${p.extraTurns ? `<span class="badge b-muted">Thêm ${p.extraTurns} lượt</span>` : ''}</span></span></span></td>
      <td data-label="Tỉ lệ trúng"><span><b class="num">${fmt(p.rate, 4)}%</b><div class="hint">${odds(p.rate)}</div></span></td>
      <td data-label="Còn lại">${s.html}</td>
      <td class="right num" data-label="Hôm nay"><span>${fmt(p.wonToday ?? 0)}${p.dailyLimit !== null ? ` / ${fmt(p.dailyLimit)}` : ''}${s.capped ? '<div class="hint">đủ số hôm nay</div>' : ''}</span></td>
      <td data-label="Đang phát"><label class="switch" title="${p.fallback ? 'Quà dự phòng luôn bật' : 'Bật hoặc tạm ngừng phát món này'}">
        <input type="checkbox" data-act="toggle" ${p.active ? 'checked' : ''} ${p.fallback ? 'disabled' : ''} aria-label="Đang phát ${esc(p.name)}"><i></i></label></td>
      <td class="acts"><div class="row-actions">
        <button class="btn" data-act="edit" aria-label="Sửa ${esc(p.name)}">${icon('edit', 15)}Sửa</button>
        ${p.fallback ? '' : `<button class="icon-btn danger" data-act="delete" title="Xóa" aria-label="Xóa ${esc(p.name)}">${icon('trash', 17)}</button>`}
      </div></td>
    </tr>`;
  };

  const plan = () => Object.fromEntries(ctx.state.original.map((p) => [p.id, p.rate]));

  const draw = () => {
    const prizes = ctx.state.prizes;
    view.innerHTML = `<div class="page">${summary(prizes)}
      <section class="card">
        <div class="card-head"><h2>Danh sách quà <small>(${prizes.length} món, ${prizes.filter((p) => p.active).length} món đang phát)</small></h2>
          ${ctx.state.original.length ? `<div class="tools"><button class="btn" data-act="original">${icon('reset', 16)}Đặt lại cấu hình gốc</button></div>` : ''}</div>
        <div class="table-wrap"><table class="table stack-sm">
          <thead><tr><th>Món quà</th><th>Tỉ lệ trúng</th><th>Còn lại</th><th class="right">Trúng hôm nay</th><th>Đang phát</th><th><span class="visually-hidden">Sửa, xóa</span></th></tr></thead>
          <tbody>${prizes.map(row).join('')}</tbody>
        </table></div>
        <div class="card-foot"><span>Món hết giải, đủ số trong ngày hoặc tạm ngừng sẽ nhường phần của mình cho quà dự phòng.</span><span>Tổng tỉ lệ đang phát <b class="num">${fmt(activeSum(prizes), 4)}%</b></span></div>
      </section></div>`;
  };

  /** Save the whole list; on success the page re-renders from the server's answer. */
  const save = async (list: Prize[], ok: string) => {
    ctx.setState(await api<AdminState>('PUT', '/admin/prizes', { prizes: list }));
    draw();
    toast(ok);
  };

  const edit = (index: number | null) => {
    const list = ctx.state.prizes;
    const p: Prize = index === null ? { ...blank(), id: newId(list) } : { ...list[index] };
    /** The whole list with this prize as `next`. A new rate makes the others share what is left of 100%. */
    const withPrize = (next: Prize) => {
      const all = list.map((x, j) => (j === index ? next : next.fallback ? { ...x, fallback: false } : { ...x }));
      if (index === null) all.push(next);
      const had = index !== null && p.active ? p.rate : 0;
      const moved = next.active && (next.rate !== had || activeSum(all) > 100);
      return { moved, all: moved ? balance(all, next.id, plan()) : all };
    };
    const readRate = (v: unknown) => Math.round((Number(v) || 0) * 10000) / 10000;
    const icons = Object.entries(PRIZE_ICONS).map(([k, label]) => `
      <label title="${label}"><input type="radio" name="icon" value="${k}" ${k === p.icon ? 'checked' : ''} aria-label="${label}"><span><img src="${prizeIconUrl(k)}" alt="" loading="lazy"></span></label>`).join('');
    const rarities = (Object.keys(RARITY) as Rarity[]).map((k) => `<option value="${k}" ${k === p.rarity ? 'selected' : ''}>${RARITY[k]}</option>`).join('');
    let changed = false;
    const d = openDrawer(index === null ? 'Thêm món quà' : 'Sửa món quà', `
      <form id="prize-form" class="form-grid" novalidate>
        <div class="field span-2"><label for="f-name">Tên món quà <span class="req">*</span></label>
          <input class="input" id="f-name" name="name" value="${esc(p.name)}" placeholder="Ví dụ: Voucher giảm 10%" required></div>
        <div class="field"><label for="f-qty">Tổng số giải</label>
          <input class="input num" id="f-qty" name="quantity" type="number" inputmode="numeric" min="0" step="1" value="${p.quantity ?? ''}" placeholder="Không giới hạn">
          <span class="hint" id="qty-hint"></span></div>
        <div class="field"><label for="f-daily">Tối đa mỗi ngày</label>
          <input class="input num" id="f-daily" name="dailyLimit" type="number" inputmode="numeric" min="1" step="1" value="${p.dailyLimit ?? ''}" placeholder="Không giới hạn">
          <span class="hint">Để trống nếu không giới hạn.</span></div>
        <div class="field span-2"><label for="f-rate">Tỉ lệ trúng</label>
          <div class="input-group"><input class="input num" id="f-rate" name="rate" type="number" inputmode="decimal" min="0" max="100" step="0.0001" value="${p.rate}" aria-describedby="rate-hint"><span class="suffix">%</span></div>
          <span class="hint" id="rate-hint" aria-live="polite"></span>
          <div id="rebalance"></div></div>
        <h3 class="section-title span-2">Cách hiển thị</h3>
        <div class="field span-2"><label for="f-desc">Mô tả cho khách</label>
          <textarea class="textarea" id="f-desc" name="desc" placeholder="Hiện trên thẻ quà khi khách trúng">${esc(p.desc)}</textarea></div>
        <div class="field span-2"><span class="label">Hình món quà</span><div class="icon-pick">${icons}</div></div>
        <div class="field"><label for="f-rarity">Độ hiếm</label><select class="select" id="f-rarity" name="rarity">${rarities}</select>
          <span class="hint">Đổi màu phong ấn và hiệu ứng mở bài.</span></div>
        <div class="field"><label for="f-extra">Cộng thêm lượt bốc</label>
          <input class="input num" id="f-extra" name="extraTurns" type="number" inputmode="numeric" min="0" max="5" step="1" value="${p.extraTurns}"></div>
        <h3 class="section-title span-2">Tùy chọn</h3>
        <div class="span-2">
          <label class="switch-row"><span><b>Đang phát</b><span class="hint">Tắt để tạm ngừng phát món này.</span></span>
            <span class="switch"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><i></i></span></label>
          <label class="switch-row"><span><b>Phát mã quà</b><span class="hint">Khách đưa mã này tại quầy để nhận quà.</span></span>
            <span class="switch"><input type="checkbox" name="voucher" ${p.voucher ? 'checked' : ''}><i></i></span></label>
          <label class="switch-row"><span><b>Quà dự phòng</b><span class="hint">Dành cho các lượt không trúng món nào khác. Luôn phát, không giới hạn số giải.</span></span>
            <span class="switch"><input type="checkbox" name="fallback" ${p.fallback ? 'checked' : ''} ${p.fallback ? 'disabled' : ''}><i></i></span></label>
        </div>
      </form>`,
      `<div id="form-error" role="alert"></div><button class="btn" data-x="close">Hủy</button><button class="btn primary" type="submit" form="prize-form" id="save-prize">${index === null ? 'Thêm món quà' : 'Lưu thay đổi'}</button>`,
      () => changed);

    const form = d.body.querySelector<HTMLFormElement>('#prize-form')!;
    const el = <T extends HTMLElement>(sel: string) => form.querySelector<T>(sel)!;
    const input = (sel: string) => el<HTMLInputElement>(sel);
    const sync = () => {
      const fb = input('[name=fallback]').checked;
      for (const q of ['#f-qty', '#f-daily', '[name=active]']) input(q).disabled = fb;
      if (fb) input('[name=active]').checked = true;
      const rate = readRate(input('#f-rate').value);
      const valid = rate >= 0 && rate <= 100;
      const { moved, all } = withPrize({ ...p, rate: valid ? rate : p.rate, active: input('[name=active]').checked, fallback: fb });
      el('#rate-hint').innerHTML = !valid ? `<span class="hint bad">${RATE_RANGE}</span>`
        : !all ? `<span class="hint bad">${NO_ONE}</span>`
        : `${odds(rate).replace(/^k/, 'K')}. ${moved ? 'Các món còn lại tự đổi để tổng đủ 100%.' : 'Đổi số này thì các món còn lại tự đổi theo cho đủ 100%.'}`;
      const was = new Map(list.map((x) => [x.id, x.rate]));
      const others = valid && moved && all ? all.filter((x) => x.id !== p.id && x.active) : [];
      const differ = others.filter((x) => x.rate !== was.get(x.id));
      el('#rebalance').innerHTML = !differ.length ? '' : `<table class="table mini rebalance">
        <thead><tr><th>Món còn lại</th><th class="right">Đang đặt</th><th class="right">Sẽ thành</th></tr></thead>
        <tbody>${differ.map((x) => `<tr><td>${esc(x.name)}</td><td class="right num">${fmt(was.get(x.id)!, 4)}%</td><td class="right num"><b>${fmt(x.rate, 4)}%</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">${differ.length < others.length ? `${others.length - differ.length} món khác giữ nguyên. ` : ''}Tổng mọi món đang phát</td><td class="right num"><b>${fmt(activeSum(all!), 4)}%</b></td></tr></tfoot></table>`;
      const qty = input('#f-qty').value;
      el('#qty-hint').textContent = p.won === 0 ? 'Để trống nếu không giới hạn.' : qty !== '' && !fb ? `Đã trúng ${fmt(p.won)}, còn ${fmt(Math.max(0, Number(qty) - p.won))}.` : `Đã trúng ${fmt(p.won)}.`;
    };
    form.addEventListener('input', () => {
      changed = true;
      sync();
    });
    sync();
    // coming from a "sắp hết" alert, the number of prizes is what needs changing
    if (params.get('sua') === p.id && !p.fallback) input('#f-qty').select();
    else input('#f-name').focus();

    const btn = d.el.querySelector<HTMLButtonElement>('#save-prize')!;
    const fail = (msg: string) => {
      d.el.querySelector('#form-error')!.innerHTML = `${icon('alert', 16)}<span>${esc(msg)}</span>`;
    };
    const submit = async () => {
      const fd = new FormData(form);
      const num = (k: string) => {
        const v = String(fd.get(k) ?? '').trim();
        return v === '' ? null : Number(v);
      };
      const fb = input('[name=fallback]').checked;
      const next: Prize = {
        ...p,
        name: String(fd.get('name') ?? '').trim(),
        desc: String(fd.get('desc') ?? '').trim(),
        icon: String(fd.get('icon') ?? p.icon),
        rarity: String(fd.get('rarity')) as Rarity,
        rate: readRate(fd.get('rate')),
        quantity: fb ? null : num('quantity'),
        dailyLimit: fb ? null : num('dailyLimit'),
        extraTurns: Number(fd.get('extraTurns')) || 0,
        voucher: input('[name=voucher]').checked,
        fallback: fb,
        active: fb || input('[name=active]').checked,
      };
      if (!next.name) {
        fail('Hãy nhập tên món quà.');
        input('#f-name').setAttribute('aria-invalid', 'true');
        return input('#f-name').focus();
      }
      const { moved, all } = withPrize(next);
      const wrong = next.rate < 0 || next.rate > 100 ? RATE_RANGE : !all ? NO_ONE : '';
      if (wrong || !all) {
        fail(wrong);
        input('#f-rate').setAttribute('aria-invalid', 'true');
        return input('#f-rate').focus();
      }
      btn.disabled = true;
      try {
        await save(all, `${index === null ? 'Đã thêm' : 'Đã lưu'} “${next.name}”${moved ? ', các món còn lại đã cân cho đủ 100%' : ''}`);
        d.close();
        view.querySelector<HTMLElement>(`tr[data-i="${index ?? all.length - 1}"] [data-act=edit]`)?.focus();
      } catch (e) {
        fail((e as Error).message);
        btn.disabled = false;
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void submit();
    });
  };

  /** Back to config.json: the whole list, or only the odds when more than the odds was changed. */
  const resetToOriginal = async () => {
    const now = ctx.state.prizes;
    const { original } = ctx.state;
    if (sameSetup(now, original)) return toast('Đang đúng cấu hình gốc, không cần đặt lại');
    const names = (list: Prize[]) => list.map((p) => `“${esc(p.name)}”`).join(', '); // the dialog takes HTML
    const added = now.filter((p) => !original.some((o) => o.id === p.id));
    const missing = original.filter((o) => !now.some((p) => p.id === o.id));
    const rates = toPlan(now, plan());
    const onlyRates = sameSetup(rates, original);
    const askWhich = !onlyRates && !sameRates(rates, now);
    const all = `Tên, hình, tỉ lệ, số giải, giới hạn mỗi ngày và công tắc bật/tắt của mọi món trở về như ban đầu.${added.length ? ` Món thêm sau sẽ bị xóa: ${names(added)}.` : ''}${missing.length ? ` Món đã xóa trở lại: ${names(missing)}.` : ''}`;
    const odd = `Giữ nguyên tên, số giải và công tắc bật/tắt.${added.length ? ` Món thêm sau về 0%: ${names(added)}.` : ''}`;
    let scope = 'all';
    const answer = confirmDialog({
      title: 'Đặt lại cấu hình gốc?',
      body: `${onlyRates ? '<p>Tỉ lệ trúng của mọi món trở về như ban đầu.</p>' : !askWhich ? `<p>${all}</p>` : `<div class="choices">
          <label><input type="radio" name="scope" value="all" checked><span><b>Toàn bộ danh sách quà</b><span class="hint">${all}</span></span></label>
          <label><input type="radio" name="scope" value="rates"><span><b>Chỉ tỉ lệ trúng</b><span class="hint">${odd}</span></span></label></div>`}
        <p class="hint">Số đã trúng, lịch sử bốc, mã quà đã phát và trang Cài đặt không đổi.</p>`,
      ok: 'Đặt lại', danger: true,
    });
    document.querySelector('.modal .choices')?.addEventListener('change', (e) => {
      scope = (e.target as HTMLInputElement).value;
    });
    if (!(await answer)) return;
    try {
      if (scope === 'rates') await save(rates, 'Tỉ lệ trúng đã về như ban đầu');
      else await save(original, 'Đã đặt lại cấu hình gốc');
      view.querySelector<HTMLElement>('[data-act=original]')?.focus({ preventScroll: true });
    } catch (ex) {
      toast((ex as Error).message, 'error');
    }
  };

  view.addEventListener('click', async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (t?.dataset.act === 'original') return void resetToOriginal();
    const tr = t?.closest<HTMLElement>('tr[data-i]');
    if (!t || !tr) return;
    const i = Number(tr.dataset.i);
    const p = ctx.state.prizes[i];
    if (t.dataset.act === 'edit') edit(i);
    else if (t.dataset.act === 'delete') {
      const ok = await confirmDialog({ title: `Xóa “${p.name}”?`, body: 'Món này sẽ không còn trong danh sách. Phần tỉ lệ của món chuyển sang quà dự phòng. Khách đã có mã vẫn đổi được quà. Nếu chỉ muốn dừng một thời gian, hãy tắt “Đang phát”.', ok: 'Xóa món quà', danger: true });
      if (!ok) return;
      try {
        await save(without(ctx.state.prizes, p.id), `Đã xóa “${p.name}”`);
      } catch (ex) {
        toast((ex as Error).message, 'error');
      }
    }
  });
  view.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.act !== 'toggle') return;
    const i = Number(t.closest<HTMLElement>('tr')!.dataset.i);
    let list = ctx.state.prizes.map((x, j) => (j === i ? { ...x, active: t.checked } : { ...x }));
    const over = t.checked && activeSum(list) > 100; // the others took its share while it was paused
    if (over) list = balance(list, list[i].id, plan()) ?? list;
    try {
      await save(list, t.checked ? `Đã bật “${list[i].name}”${over ? ', các món còn lại đã cân cho đủ 100%' : ''}` : `Đã tạm ngừng “${list[i].name}”`);
      view.querySelector<HTMLElement>(`tr[data-i="${i}"] [data-act=toggle]`)?.focus({ preventScroll: true });
    } catch (ex) {
      t.checked = !t.checked;
      toast((ex as Error).message, 'error');
    }
  });

  draw();
  const wanted = ctx.state.prizes.findIndex((p) => p.id === params.get('sua'));
  if (wanted >= 0) {
    edit(wanted);
    history.replaceState(null, '', '#/qua'); // a reload should show the list, not the drawer again
  }
  return {
    add: () => edit(null),
    resetWon: async () => {
      const ok = await confirmDialog({
        title: 'Bắt đầu đợt khuyến mại mới?',
        body: 'Số giải đã trúng của mọi món về 0, nên kho quà đầy lại như ban đầu. Lịch sử bốc và mã quà đã phát vẫn giữ nguyên.',
        ok: 'Bắt đầu đợt mới', danger: true,
      });
      if (!ok) return;
      try {
        ctx.setState(await api<AdminState>('POST', '/admin/reset-won'));
        draw();
        toast('Đã bắt đầu đợt mới, kho quà đầy lại');
      } catch (ex) {
        toast((ex as Error).message, 'error');
      }
    },
  };
}
