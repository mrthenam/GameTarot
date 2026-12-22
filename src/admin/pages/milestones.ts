// Quà sưu tầm: the gifts for having 7, 14 and all 22 cards, shown under the prize list and edited in a drawer.
import { api, type AdminState, type Milestone, type Rarity } from '../api';
import { esc, fmt, icon, iconPicker, openDrawer, prizeIconUrl, rarityBadge, rarityOptions, stockOf, toast } from '../ui';
import type { Ctx } from '../main';

const title = (m: Milestone) => (m.cards === 22 ? 'Trọn bộ 22 lá' : `Đủ ${m.cards} lá`);

export function milestoneCard({ milestones, settings }: AdminState): string {
  if (!milestones.length) return '';
  const pace = (m: Milestone) => `khoảng ${fmt(Math.ceil(m.draws))} lượt bốc, ${fmt(Math.ceil(m.draws / settings.turnsPerDay))} ngày`;
  return `<section class="card">
    <div class="card-head"><h2>Quà sưu tầm <small>(tặng khi khách có đủ số lá bài khác nhau)</small></h2></div>
    <div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Phần thưởng</th><th>Mốc</th><th>Còn lại</th><th>Đang phát</th><th><span class="visually-hidden">Sửa</span></th></tr></thead>
      <tbody>${milestones.map((m) => `<tr class="${m.active ? '' : 'off'}" data-m="${m.cards}">
        <td class="main"><span class="prize"><span class="thumb"><img src="${prizeIconUrl(m.icon)}" alt=""></span><span><b>${esc(m.name)}</b><span class="tags">${rarityBadge(m.rarity)}</span></span></span></td>
        <td data-label="Mốc"><span><b>${title(m)}</b><div class="hint">${pace(m)}</div></span></td>
        <td data-label="Còn lại">${stockOf({ ...m, dailyLimit: null }).html}</td>
        <td data-label="Đang phát"><label class="switch" title="Bật hoặc tạm ngừng phần thưởng này"><input type="checkbox" data-act="m-toggle" ${m.active ? 'checked' : ''} aria-label="Đang phát ${esc(m.name)}"><i></i></label></td>
        <td class="acts"><div class="row-actions"><button class="btn" data-act="m-edit" aria-label="Sửa phần thưởng ${title(m)}">${icon('edit', 15)}Sửa</button></div></td></tr>`).join('')}</tbody>
    </table></div>
    <div class="card-foot"><span>Mỗi khách nhận mỗi mốc một lần. Số lượt và số ngày là trung bình, tính với ${fmt(settings.turnsPerDay)} lượt mỗi ngày.</span></div>
  </section>`;
}

/** `redraw` shows the page again from the new state. */
export function bindMilestones(view: HTMLElement, ctx: Ctx, redraw: () => void) {
  const rowOf = (e: Event) => ctx.state.milestones.find((m) => m.cards === Number((e.target as HTMLElement).closest<HTMLElement>('tr[data-m]')?.dataset.m));
  const save = async (next: Milestone, ok: string) => {
    ctx.setState(await api<AdminState>('PUT', '/admin/milestones', { milestones: [next] }));
    redraw();
    toast(ok);
  };

  const edit = (m: Milestone) => {
    let changed = false;
    const d = openDrawer(`Phần thưởng ${title(m).toLowerCase()}`, `
      <form id="milestone-form" class="form-grid" novalidate>
        <div class="field span-2"><label for="m-name">Tên phần thưởng <span class="req">*</span></label>
          <input class="input" id="m-name" name="name" value="${esc(m.name)}" required></div>
        <div class="field span-2"><label for="m-qty">Tổng số phần</label>
          <input class="input num" id="m-qty" name="quantity" type="number" inputmode="numeric" min="0" step="1" value="${m.quantity ?? ''}" placeholder="Không giới hạn">
          <span class="hint">${m.won ? `Đã phát ${fmt(m.won)}. ` : ''}Để trống nếu không giới hạn. Khách thấy số phần còn lại trong Túi quà.</span></div>
        <div class="field span-2"><label for="m-desc">Mô tả cho khách</label>
          <textarea class="textarea" id="m-desc" name="desc" placeholder="Hiện cạnh mã quà">${esc(m.desc)}</textarea></div>
        <div class="field span-2"><span class="label">Hình phần thưởng</span>${iconPicker(m.icon)}</div>
        <div class="field span-2"><label for="m-rarity">Độ hiếm</label><select class="select" id="m-rarity" name="rarity">${rarityOptions(m.rarity)}</select>
          <span class="hint">Đổi màu của mốc này trong Túi quà.</span></div>
        <div class="span-2"><label class="switch-row"><span><b>Đang phát</b><span class="hint">Tắt thì mốc này không hiện trong Túi quà.</span></span>
          <span class="switch"><input type="checkbox" name="active" ${m.active ? 'checked' : ''}><i></i></span></label></div>
      </form>`,
      '<div id="form-error" role="alert"></div><button class="btn" data-x="close">Hủy</button><button class="btn primary" type="submit" form="milestone-form">Lưu thay đổi</button>',
      () => changed);
    const form = d.body.querySelector<HTMLFormElement>('#milestone-form')!;
    const btn = d.el.querySelector<HTMLButtonElement>('[type=submit]')!;
    form.addEventListener('input', () => (changed = true));
    form.querySelector<HTMLInputElement>('#m-name')!.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const text = (k: string) => String(fd.get(k) ?? '').trim();
      btn.disabled = true;
      try {
        await save({
          ...m, name: text('name'), desc: text('desc'), icon: text('icon') || m.icon, rarity: text('rarity') as Rarity,
          quantity: text('quantity') === '' ? null : Number(text('quantity')), active: fd.has('active'),
        }, `Đã lưu phần thưởng ${title(m).toLowerCase()}`);
        d.close();
        view.querySelector<HTMLElement>(`tr[data-m="${m.cards}"] [data-act=m-edit]`)?.focus();
      } catch (ex) {
        d.el.querySelector('#form-error')!.innerHTML = `${icon('alert', 16)}<span>${esc((ex as Error).message)}</span>`;
        btn.disabled = false;
      }
    });
  };

  view.addEventListener('click', (e) => {
    const m = rowOf(e);
    if (m && (e.target as HTMLElement).closest('[data-act=m-edit]')) edit(m);
  });
  view.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    const m = rowOf(e);
    if (!m || t.dataset.act !== 'm-toggle') return;
    try {
      await save({ ...m, active: t.checked }, t.checked ? `Đã bật phần thưởng ${title(m).toLowerCase()}` : `Đã tạm ngừng phần thưởng ${title(m).toLowerCase()}`);
      view.querySelector<HTMLElement>(`tr[data-m="${m.cards}"] [data-act=m-toggle]`)?.focus({ preventScroll: true });
    } catch (ex) {
      t.checked = !t.checked;
      toast((ex as Error).message, 'error');
    }
  });
}
