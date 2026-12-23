// How orders and reviews look to customers and the restaurant.
const { h, money } = require('./views');

const date = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const time = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeStyle: 'short' });
const badge = (status) => `<span class="badge ${status.toLowerCase().replaceAll(' ', '-')}">${status}</span>`;

const choiceText = (i) => `${i.size || i.extras ? `<small>${h([i.size, i.extras].filter(Boolean).join(', '))}</small>` : ''}${i.note ? `<small class="note"><span>Note:</span> <span translate="no">${h(i.note)}</span></small>` : ''}`;
const itemsView = (items, extra = () => '') => `<ul class="mini">${items.map((i) => `<li><img src="${h(i.image)}" alt="" width="400" height="300"><span><b>${i.qty} ×</b> ${h(i.name)}${choiceText(i)}${extra(i)}</span><strong>${money(i.price * i.qty)}</strong></li>`).join('')}</ul>`;
const sumsView = (subtotal, fee, total, label, discount = 0, code = '') => `<dl class="sums"><div><dt>Food</dt><dd>${money(subtotal)}</dd></div>${discount ? `<div class="off"><dt><span>Discount</span> <span translate="no">${h(code)}</span></dt><dd>${money(-discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${fee ? money(fee) : 'Free'}</dd></div><div class="grand"><dt>${label}</dt><dd>${money(total)}</dd></div></dl>`;
const orderSums = (o) => sumsView(o.total - o.delivery_fee + o.discount, o.delivery_fee, o.status === 'Cancelled' ? 0 : o.total, { Cancelled: 'Cancelled, nothing to pay', Delivered: 'Paid in cash' }[o.status] || 'To pay in cash', o.discount, o.discount_code);

const stars = (rating) => `<span class="stars" aria-hidden="true">${'★'.repeat(Math.floor(rating))}${'☆'.repeat(5 - Math.floor(rating))}</span><span class="hide">${rating} out of 5 stars</span>`;
// Customers see only the first name.
const reviewView = (r, actions = '') => `<li><p>${stars(r.rating)} <strong translate="no">${h(r.name.trim().split(/\s+/)[0])}</strong> <span class="meta">${day(r.created_at)}</span></p>${r.body ? `<p class="lines" translate="no">${h(r.body)}</p>` : ''}${actions}</li>`;

module.exports = { date, day, time, badge, choiceText, itemsView, sumsView, orderSums, stars, reviewView };
