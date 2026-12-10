require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ModalBuilder, TextInputBuilder,
  TextInputStyle, PermissionFlagsBits: P, ChannelType, SlashCommandBuilder, AttachmentBuilder,
  MessageFlags,
} = require('discord.js');

const EPH = MessageFlags.Ephemeral;

/* ═══════════════════════════ DATABASE (json file) ═══════════════════════════ */

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const defaults = () => ({
  counter: 0,
  settings: {
    categoryId: null, staffRoleId: null, transcriptChannelId: null, logChannelId: null,
    vouchChannelId: null, reviewChannelId: null, paymentLogChannelId: null,
    orderLogChannelId: null, infoChannelId: null,
    maxTickets: 2, currency: '$', panelRef: null,
    autoResponder: {
      enabled: true,
      message: 'hey {user}, thanks for opening a ticket! 🍪\nplease be patient, a staff member will be with you shortly.\nin the meantime have your **inspo** and **payment method** ready 🤍',
    },
    panel: {
      title: '🎄 tickets 🍪',
      description:
        "🧦 ꒰ before you open a ticket make sure you've read {info}\n" +
        '🏠 ꒰ have inspo or a clear idea of what you want\n' +
        '🤍 ꒰ do not rush us, most of us are students or work\n' +
        '🍪 ꒰ have payment method ready',
      color: '#f7c6d9', image: null, footer: null, placeholder: 'open a ticket',
    },
    services: {
      title: '🎄 services 🏠',
      description: '🍪 ꒰ choose the service you want to order!',
      placeholder: 'choose the service you want',
    },
  },
  mainOptions: [
    { id: 'order', label: 'order', emoji: '🍪', description: 'order a service', type: 'services' },
    { id: 'support', label: 'support ticket', emoji: '🧦', description: 'questions or help', type: 'ticket' },
    { id: 'assets', label: 'asset pack', emoji: '🏠', description: 'asset pack requests', type: 'ticket' },
  ],
  services: ['ugc', 'necklaces', 'logos', 'gfx', 'maps', 'edits', 'clothing', 'concepts', 'cac', 'art', 'animations', 'other']
    .map((n) => ({ id: n, label: n, emoji: '🎀', description: null })),
  forms: {
    order: [
      { label: 'what would you like?', placeholder: 'describe your order in detail', style: 'paragraph', required: true },
      { label: 'inspo / references', placeholder: 'links or examples', style: 'paragraph', required: false },
      { label: 'budget', placeholder: 'e.g. 20', style: 'short', required: true },
      { label: 'deadline', placeholder: 'e.g. 2 weeks, none', style: 'short', required: false },
    ],
    support: [
      { label: 'what do you need help with?', placeholder: 'tell us what is going on', style: 'paragraph', required: true },
    ],
    assets: [
      { label: 'which asset pack?', placeholder: 'name or link', style: 'short', required: true },
      { label: 'extra details', placeholder: 'anything else we should know', style: 'paragraph', required: false },
    ],
    default: [
      { label: 'how can we help?', placeholder: 'tell us what you need', style: 'paragraph', required: true },
    ],
  },
  paymentMethods: [],
  tickets: {}, queue: [], vouches: [], reviews: [], payments: [],
});

function loadDB() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const d = defaults();
  if (!fs.existsSync(DB_FILE)) return d;
  const s = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const ss = s.settings || {};
  return {
    ...d, ...s,
    settings: {
      ...d.settings, ...ss,
      autoResponder: { ...d.settings.autoResponder, ...ss.autoResponder },
      panel: { ...d.settings.panel, ...ss.panel },
      services: { ...d.settings.services, ...ss.services },
    },
  };
}
let db = loadDB();
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
save();

/* ═══════════════════════════ HELPERS ═══════════════════════════ */

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const eph = (content) => ({ content, flags: EPH });
const say = (i, content) => (i.deferred || i.replied ? i.editReply({ content }) : i.reply(eph(content)));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const isEmoji = (e) => /^(\p{Extended_Pictographic}|\p{Regional_Indicator})/u.test(e) || /^<a?:\w+:\d+>$/.test(e);
const nl = (s) => (s ? s.replace(/\\n/g, '\n') : s);
const color = () => db.settings.panel.color || '#f7c6d9';
const emb = (title, desc) => { const e = new EmbedBuilder().setColor(color()); if (title) e.setTitle(title); if (desc) e.setDescription(desc); return e; };
const money = (n) => `${db.settings.currency}${Number(n).toFixed(2)}`;
const ts = (ms, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const stars = (n) => '⭐'.repeat(n);
const chMention = (id) => (id ? `<#${id}>` : '`not set`');
const isStaff = (m) => m.permissions.has(P.Administrator) || (db.settings.staffRoleId && m.roles.cache.has(db.settings.staffRoleId));
const isAdmin = (i) => i.memberPermissions.has(P.ManageGuild);

async function sendTo(key, payload) {
  const id = db.settings[key];
  if (!id) return null;
  const ch = await client.channels.fetch(id).catch(() => null);
  return ch ? ch.send(payload).catch(() => null) : null;
}

function selOption(o) {
  const b = new StringSelectMenuOptionBuilder().setLabel(o.label.slice(0, 100)).setValue(o.id);
  if (o.description) b.setDescription(o.description.slice(0, 100));
  if (o.emoji) b.setEmoji(o.emoji);
  return b;
}

function panelPayload() {
  const s = db.settings.panel;
  const info = db.settings.infoChannelId ? `<#${db.settings.infoChannelId}>` : '**info**';
  const e = new EmbedBuilder().setColor(color()).setTitle(s.title).setDescription(s.description.split('{info}').join(info));
  if (s.image) e.setImage(s.image);
  if (s.footer) e.setFooter({ text: s.footer });
  const menu = new StringSelectMenuBuilder().setCustomId('panel:main').setPlaceholder(s.placeholder || 'open a ticket')
    .addOptions(db.mainOptions.map(selOption));
  return { embeds: [e], components: [new ActionRowBuilder().addComponents(menu)] };
}

async function refreshPanel() {
  const r = db.settings.panelRef;
  if (!r || !db.mainOptions.length) return;
  try {
    const ch = await client.channels.fetch(r.channelId);
    const m = await ch.messages.fetch(r.messageId);
    await m.edit(panelPayload());
  } catch { /* panel message was deleted */ }
}

function servicesPayload() {
  const s = db.settings.services;
  const menu = new StringSelectMenuBuilder().setCustomId('panel:service').setPlaceholder(s.placeholder)
    .addOptions(db.services.map(selOption));
  return { embeds: [emb(s.title, s.description)], components: [new ActionRowBuilder().addComponents(menu)] };
}

function resolveForm(option, service) {
  const f = db.forms;
  const pick = (k) => (Array.isArray(f[k]) ? f[k] : null);
  return (service && pick(service.id)) || pick(option.id) || (option.type === 'services' ? pick('order') : null) || f.default || [];
}

const formKeys = () => [...new Set(['default', 'order', 'support', 'assets', ...db.mainOptions.map((o) => o.id), ...db.services.map((s) => s.id)])];

function buildModal(customId, title, questions) {
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  questions.slice(0, 5).forEach((q, n) => {
    const t = new TextInputBuilder().setCustomId('q' + n).setLabel(q.label.slice(0, 45))
      .setStyle(q.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(q.required !== false).setMaxLength(q.style === 'paragraph' ? 1000 : 200);
    if (q.placeholder) t.setPlaceholder(q.placeholder.slice(0, 100));
    m.addComponents(new ActionRowBuilder().addComponents(t));
  });
  return m;
}

const ctrlRow = (claimed) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ticket:close').setLabel('close').setEmoji('🔒').setStyle(ButtonStyle.Danger),
  new ButtonBuilder().setCustomId('ticket:claim').setLabel(claimed ? 'claimed' : 'claim').setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(!!claimed),
);

/* ═══════════════════════════ TICKETS ═══════════════════════════ */

async function startTicket(i, option, service) {
  const mine = Object.values(db.tickets).filter((t) => t.userId === i.user.id && t.status === 'open');
  if (mine.length >= db.settings.maxTickets) {
    return say(i, `you already have ${mine.length} open ticket(s): ${mine.map((t) => `<#${t.channelId}>`).join(' ')}`);
  }
  const questions = resolveForm(option, service);
  if (!questions.length) {
    await i.deferReply({ flags: EPH });
    return createTicket(i, option, service, []);
  }
  return i.showModal(buildModal(`form:${option.id}:${service ? service.id : '-'}`, `${(service || option).label} form`, questions));
}

async function createTicket(i, option, service, answers) {
  const g = i.guild; const s = db.settings;
  const typeId = service ? service.id : option.id;
  const label = service ? service.label : option.label;
  db.counter += 1;
  const num = String(db.counter).padStart(4, '0');

  const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
  const overwrites = [
    { id: g.id, deny: [P.ViewChannel] },
    { id: i.user.id, allow },
    { id: client.user.id, allow: [...allow, P.ManageChannels, P.ManageMessages] },
  ];
  if (s.staffRoleId) overwrites.push({ id: s.staffRoleId, allow: [...allow, P.ManageMessages] });

  let ch;
  try {
    ch = await g.channels.create({
      name: `${typeId}-${num}`.slice(0, 90), type: ChannelType.GuildText,
      parent: s.categoryId || null, topic: `ticket #${num} • ${i.user.tag} (${i.user.id}) • ${label}`,
      permissionOverwrites: overwrites,
    });
  } catch (e) {
    db.counter -= 1;
    console.error(e);
    return say(i, "i couldn't create the ticket channel. make sure i have **manage channels** + **manage roles** and the ticket category is set with /setup.");
  }

  const t = {
    id: num, channelId: ch.id, userId: i.user.id, type: typeId, label, optionId: option.id, serviceId: service ? service.id : null,
    status: 'open', claimedBy: null, createdAt: Date.now(), answers, paid: false, price: null,
  };
  db.tickets[ch.id] = t;

  const info = emb(`🎫 ticket #${num}`)
    .addFields(
      { name: 'opened by', value: `${i.user}`, inline: true },
      { name: 'type', value: label, inline: true },
      { name: 'opened', value: ts(t.createdAt), inline: true },
    );
  answers.forEach((a) => info.addFields({ name: a.q.slice(0, 256), value: (a.a || '—').slice(0, 1024) }));

  const ping = `${i.user}${s.staffRoleId ? ` <@&${s.staffRoleId}>` : ''}`;
  const ctrl = await ch.send({ content: ping, embeds: [info], components: [ctrlRow(false)], allowedMentions: { users: [i.user.id], roles: s.staffRoleId ? [s.staffRoleId] : [] } });
  t.controlMessageId = ctrl.id;

  if (s.autoResponder.enabled) {
    const text = s.autoResponder.message
      .split('{user}').join(`${i.user}`).split('{service}').join(label)
      .split('{ticket}').join(`#${num}`).split('{staff}').join(s.staffRoleId ? `<@&${s.staffRoleId}>` : 'staff');
    await ch.send({ embeds: [emb(null, text)] });
  }
  save();
  sendTo('logChannelId', { embeds: [emb('📂 ticket opened').addFields(
    { name: 'ticket', value: `${ch} (#${num})`, inline: true },
    { name: 'user', value: `${i.user}`, inline: true },
    { name: 'type', value: label, inline: true })] });
  return i.editReply({ content: `🍪 your ticket has been created: ${ch}` });
}

async function buildTranscript(channel) {
  const all = []; let before;
  while (all.length < 5000) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch || !batch.size) break;
    all.push(...batch.values()); before = batch.last().id;
  }
  all.reverse();
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rows = all.map((m) => {
    const embeds = m.embeds.map((e) => `<div class="embed">${e.title ? `<b>${esc(e.title)}</b><br>` : ''}${esc(e.description || '').replace(/\n/g, '<br>')}${e.fields.map((f) => `<br><b>${esc(f.name)}</b>: ${esc(f.value).replace(/\n/g, '<br>')}`).join('')}</div>`).join('');
    const files = m.attachments.map((a) => `<div><a href="${esc(a.url)}">📎 ${esc(a.name)}</a></div>`).join('');
    return `<div class="msg"><img src="${esc(m.author.displayAvatarURL({ size: 64 }))}"><div><span class="n">${esc(m.author.username)}</span>${m.author.bot ? '<span class="bot">APP</span>' : ''}<span class="t">${m.createdAt.toUTCString()}</span><div>${esc(m.cleanContent).replace(/\n/g, '<br>')}</div>${embeds}${files}</div></div>`;
  }).join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(channel.name)}</title><style>
body{background:#1e1e2e;color:#dcddde;font-family:Arial,sans-serif;padding:20px;max-width:900px;margin:auto}
h2{color:#f7c6d9}.msg{display:flex;gap:12px;margin:14px 0}.msg img{width:40px;height:40px;border-radius:50%}
.n{font-weight:bold;color:#fff}.t{color:#888;font-size:12px;margin-left:8px}.bot{background:#5865f2;color:#fff;font-size:10px;padding:1px 4px;border-radius:3px;margin-left:6px}
.embed{border-left:4px solid #f7c6d9;background:#2b2b3b;padding:8px;margin-top:4px;border-radius:4px}a{color:#8ab4ff}</style></head>
<body><h2>transcript • #${esc(channel.name)}</h2><p>${all.length} messages • generated ${new Date().toUTCString()}</p><hr>${rows}</body></html>`;
  return { buffer: Buffer.from(html), name: `transcript-${channel.name}.html`, count: all.length };
}

async function closeTicket(channel, closer, reason) {
  const t = db.tickets[channel.id];
  if (!t || t.status !== 'open') return;
  t.status = 'closed'; t.closedAt = Date.now(); t.closedBy = closer.id; t.closeReason = reason || null;
  db.queue = db.queue.filter((q) => q.channelId !== channel.id);
  save();

  const tr = await buildTranscript(channel);
  const file = () => new AttachmentBuilder(tr.buffer, { name: tr.name });
  const e = emb(`🔒 ticket #${t.id} closed`).addFields(
    { name: 'opened by', value: `<@${t.userId}>`, inline: true },
    { name: 'closed by', value: `<@${closer.id}>`, inline: true },
    { name: 'claimed by', value: t.claimedBy ? `<@${t.claimedBy}>` : 'nobody', inline: true },
    { name: 'type', value: t.label, inline: true },
    { name: 'messages', value: String(tr.count), inline: true },
    { name: 'reason', value: reason || 'no reason given', inline: true },
  );
  const target = db.settings.transcriptChannelId ? 'transcriptChannelId' : 'logChannelId';
  await sendTo(target, { embeds: [e], files: [file()] });
  if (target !== 'logChannelId') await sendTo('logChannelId', { embeds: [e] });

  const user = await client.users.fetch(t.userId).catch(() => null);
  if (user) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`review:open:${t.id}`).setLabel('leave a review').setEmoji('🌸').setStyle(ButtonStyle.Primary));
    user.send({ embeds: [emb(`🤍 your ticket #${t.id} was closed`, 'thank you for choosing us! your transcript is attached.\nwe\'d love to hear how it went:')], files: [file()], components: [row] }).catch(() => {});
  }
  await channel.send({ embeds: [emb(null, '🔒 this ticket will be deleted in a few seconds…')] }).catch(() => {});
  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

async function doClaim(channel, member, claim) {
  const t = db.tickets[channel.id];
  if (claim && t.claimedBy) return `already claimed by <@${t.claimedBy}>`;
  t.claimedBy = claim ? member.id : null; save();
  channel.messages.fetch(t.controlMessageId).then((m) => m.edit({ components: [ctrlRow(claim)] })).catch(() => {});
  return null;
}

async function needTicket(i, staffOnly) {
  const t = db.tickets[i.channelId];
  if (!t || t.status !== 'open') { await say(i, 'this can only be used inside an open ticket.'); return null; }
  if (staffOnly && !isStaff(i.member)) { await say(i, 'only staff can use this.'); return null; }
  return t;
}

/* ═══════════════════════════ QUEUE / PAYMENTS / ORDERS ═══════════════════════════ */

function addToQueue(t, note) {
  let q = db.queue.find((x) => x.channelId === t.channelId);
  if (!q) {
    q = { channelId: t.channelId, ticketId: t.id, userId: t.userId, service: t.label, status: 'waiting', note: note || null, addedAt: Date.now() };
    db.queue.push(q); save();
  }
  return q;
}
const queueSorted = () => db.queue.slice().sort((a, b) => a.addedAt - b.addedAt);

function recordPayment(t, staff, amount, method) {
  const p = { id: db.payments.length + 1, ticketId: t.id, channelId: t.channelId, userId: t.userId, staffId: staff.id, amount, method: method || null, at: Date.now() };
  db.payments.push(p); t.paid = true; t.price = amount; delete t.pendingPayment; save();
  sendTo('paymentLogChannelId', { embeds: [emb(`💸 payment #${p.id} confirmed`).addFields(
    { name: 'ticket', value: `<#${t.channelId}> (#${t.id})`, inline: true },
    { name: 'customer', value: `<@${t.userId}>`, inline: true },
    { name: 'amount', value: money(amount), inline: true },
    { name: 'method', value: method || 'n/a', inline: true },
    { name: 'confirmed by', value: `<@${staff.id}>`, inline: true },
    { name: 'service', value: t.label, inline: true })] });
  return p;
}

async function postReview(user, { rating, comment, service, ticketId }) {
  const r = { userId: user.id, rating, comment, service: service || null, ticketId: ticketId || null, at: Date.now() };
  db.reviews.push(r); save();
  const e = emb('🌸 new review').setDescription(`${stars(rating)}\n${comment}`)
    .addFields({ name: 'from', value: `${user}`, inline: true });
  if (service) e.addFields({ name: 'service', value: service, inline: true });
  e.setThumbnail(user.displayAvatarURL()).setTimestamp();
  return sendTo(db.settings.reviewChannelId ? 'reviewChannelId' : 'vouchChannelId', { embeds: [e] });
}

/* ═══════════════════════════ COMMAND DEFINITIONS ═══════════════════════════ */

const txt = (n, d, req = false) => (o) => o.setName(n).setDescription(d).setRequired(req);
const tch = (n, d) => (o) => o.setName(n).setDescription(d).addChannelTypes(ChannelType.GuildText);
const auto = (n, d, req = true) => (o) => o.setName(n).setDescription(d).setRequired(req).setAutocomplete(true);

const commands = [
  new SlashCommandBuilder().setName('setup').setDescription('configure the ticket bot').setDefaultMemberPermissions(P.ManageGuild)
    .addChannelOption((o) => o.setName('category').setDescription('category tickets are created in').addChannelTypes(ChannelType.GuildCategory))
    .addRoleOption((o) => o.setName('staff-role').setDescription('role that can see and manage tickets'))
    .addChannelOption(tch('transcripts', 'where transcripts are sent'))
    .addChannelOption(tch('logs', 'ticket open/close logs'))
    .addChannelOption(tch('vouches', 'where vouches are posted'))
    .addChannelOption(tch('reviews', 'where reviews are posted'))
    .addChannelOption(tch('payment-log', 'where confirmed payments are logged'))
    .addChannelOption(tch('order-log', 'where order confirmations are logged'))
    .addChannelOption(tch('info-channel', 'your #info channel (shown on the panel)'))
    .addIntegerOption((o) => o.setName('max-tickets').setDescription('max open tickets per user').setMinValue(1).setMaxValue(10))
    .addStringOption(txt('currency', 'currency symbol, e.g. $ or £')),

  new SlashCommandBuilder().setName('panel').setDescription('manage the ticket panel').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName('send').setDescription('post the ticket panel').addChannelOption(tch('channel', 'channel (default: here)')))
    .addSubcommand((s) => s.setName('edit').setDescription('edit the main panel text')
      .addStringOption(txt('title', 'panel title')).addStringOption(txt('description', 'use \\n for new lines, {info} for the info channel'))
      .addStringOption(txt('color', 'hex colour e.g. #f7c6d9')).addStringOption(txt('image', 'banner image url (or "none")'))
      .addStringOption(txt('footer', 'footer text (or "none")')).addStringOption(txt('placeholder', 'dropdown placeholder')))
    .addSubcommand((s) => s.setName('services').setDescription('edit the services menu text')
      .addStringOption(txt('title', 'title')).addStringOption(txt('description', 'description, use \\n for new lines'))
      .addStringOption(txt('placeholder', 'dropdown placeholder'))),

  new SlashCommandBuilder().setName('option').setDescription('add/remove options on the MAIN panel (order, support...)').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName('add').setDescription('add a main panel option')
      .addStringOption(txt('label', 'name shown in the dropdown', true))
      .addStringOption(txt('emoji', 'emoji (unicode or <:name:id>)'))
      .addStringOption(txt('description', 'small text under the name'))
      .addStringOption((o) => o.setName('type').setDescription('what happens when picked').addChoices(
        { name: 'opens a ticket form', value: 'ticket' }, { name: 'opens the services menu', value: 'services' })))
    .addSubcommand((s) => s.setName('remove').setDescription('remove a main panel option').addStringOption(auto('id', 'option to remove')))
    .addSubcommand((s) => s.setName('list').setDescription('list main panel options')),

  new SlashCommandBuilder().setName('service').setDescription('add/remove options on the SERVICES menu (ugc, logos...)').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName('add').setDescription('add a service')
      .addStringOption(txt('label', 'service name', true)).addStringOption(txt('emoji', 'emoji (unicode or <:name:id>)'))
      .addStringOption(txt('description', 'small text under the name')))
    .addSubcommand((s) => s.setName('remove').setDescription('remove a service').addStringOption(auto('id', 'service to remove')))
    .addSubcommand((s) => s.setName('list').setDescription('list services')),

  new SlashCommandBuilder().setName('form').setDescription('edit the questions people answer when opening a ticket').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName('add').setDescription('add a question (max 5 per form)')
      .addStringOption(auto('key', 'which form (order, support, assets, a service id...)'))
      .addStringOption(txt('label', 'the question (max 45 chars)', true))
      .addStringOption((o) => o.setName('style').setDescription('answer size').addChoices({ name: 'short', value: 'short' }, { name: 'paragraph', value: 'paragraph' }))
      .addBooleanOption((o) => o.setName('required').setDescription('must be answered (default yes)'))
      .addStringOption(txt('placeholder', 'grey hint text')))
    .addSubcommand((s) => s.setName('remove').setDescription('remove a question').addStringOption(auto('key', 'form'))
      .addIntegerOption((o) => o.setName('number').setDescription('question number from /form list').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('list').setDescription('show a form').addStringOption(auto('key', 'form')))
    .addSubcommand((s) => s.setName('reset').setDescription('delete a custom form (falls back to default)').addStringOption(auto('key', 'form'))),

  new SlashCommandBuilder().setName('autoresponder').setDescription('message sent automatically when a ticket opens').setDefaultMemberPermissions(P.ManageGuild)
    .addStringOption(txt('message', 'use {user} {service} {ticket} {staff} and \\n for new lines'))
    .addBooleanOption((o) => o.setName('enabled').setDescription('turn on/off')),

  new SlashCommandBuilder().setName('ticket').setDescription('ticket commands')
    .addSubcommand((s) => s.setName('close').setDescription('close this ticket').addStringOption(txt('reason', 'reason')))
    .addSubcommand((s) => s.setName('claim').setDescription('claim this ticket'))
    .addSubcommand((s) => s.setName('unclaim').setDescription('unclaim this ticket'))
    .addSubcommand((s) => s.setName('add').setDescription('add someone to this ticket').addUserOption((o) => o.setName('user').setDescription('user').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('remove someone from this ticket').addUserOption((o) => o.setName('user').setDescription('user').setRequired(true)))
    .addSubcommand((s) => s.setName('rename').setDescription('rename this ticket').addStringOption(txt('name', 'new name', true)))
    .addSubcommand((s) => s.setName('transcript').setDescription('generate a transcript of this ticket')),

  new SlashCommandBuilder().setName('queue').setDescription('order queue')
    .addSubcommand((s) => s.setName('view').setDescription('see the current queue'))
    .addSubcommand((s) => s.setName('position').setDescription('see your place in the queue (use in your ticket)'))
    .addSubcommand((s) => s.setName('add').setDescription('[staff] add this ticket to the queue').addStringOption(txt('note', 'note')))
    .addSubcommand((s) => s.setName('status').setDescription('[staff] update this order\'s status')
      .addStringOption((o) => o.setName('status').setDescription('new status').setRequired(true).addChoices(
        { name: 'waiting', value: 'waiting' }, { name: 'in progress', value: 'in progress' },
        { name: 'on hold', value: 'on hold' }, { name: 'finished', value: 'finished' })))
    .addSubcommand((s) => s.setName('remove').setDescription('[staff] remove this ticket from the queue'))
    .addSubcommand((s) => s.setName('clear').setDescription('[admin] clear the whole queue')),

  new SlashCommandBuilder().setName('payment').setDescription('payments')
    .addSubcommand((s) => s.setName('request').setDescription('[staff] request payment in this ticket')
      .addNumberOption((o) => o.setName('amount').setDescription('amount').setRequired(true).setMinValue(0))
      .addStringOption(txt('method', 'preferred method')).addStringOption(txt('note', 'note for the customer')))
    .addSubcommand((s) => s.setName('confirm').setDescription('[staff] confirm a payment in this ticket')
      .addNumberOption((o) => o.setName('amount').setDescription('amount received').setRequired(true).setMinValue(0))
      .addStringOption(txt('method', 'method used')))
    .addSubcommand((s) => s.setName('methods').setDescription('show accepted payment methods'))
    .addSubcommand((s) => s.setName('method-add').setDescription('[admin] add a payment method')
      .addStringOption(txt('name', 'e.g. paypal', true)).addStringOption(txt('details', 'e.g. email / link / instructions', true)))
    .addSubcommand((s) => s.setName('method-remove').setDescription('[admin] remove a payment method').addStringOption(auto('name', 'method')))
    .addSubcommand((s) => s.setName('log').setDescription('[staff] recent payments')),

  new SlashCommandBuilder().setName('order').setDescription('orders')
    .addSubcommand((s) => s.setName('confirm').setDescription('[staff] send the order confirmation for this ticket')
      .addNumberOption((o) => o.setName('price').setDescription('final price').setMinValue(0))
      .addStringOption(txt('deadline', 'estimated delivery')).addStringOption(txt('notes', 'extra notes'))),

  new SlashCommandBuilder().setName('vouch').setDescription('vouch for a staff member / seller')
    .addUserOption((o) => o.setName('user').setDescription('who you are vouching for').setRequired(true))
    .addIntegerOption((o) => o.setName('rating').setDescription('1-5').setRequired(true).setMinValue(1).setMaxValue(5))
    .addStringOption(txt('message', 'your vouch', true))
    .addAttachmentOption((o) => o.setName('proof').setDescription('screenshot of the finished work (optional)')),

  new SlashCommandBuilder().setName('vouches').setDescription('see vouch stats')
    .addUserOption((o) => o.setName('user').setDescription('whose vouches (default: server totals)')),

  new SlashCommandBuilder().setName('review').setDescription('leave a review of your experience')
    .addIntegerOption((o) => o.setName('rating').setDescription('1-5').setRequired(true).setMinValue(1).setMaxValue(5))
    .addStringOption(txt('comment', 'your review', true)).addStringOption(txt('service', 'what you ordered')),
].map((c) => c.toJSON());

/* ═══════════════════════════ COMMAND HANDLERS ═══════════════════════════ */

async function handleCommand(i) {
  if (!i.inGuild()) return i.reply(eph('use this in the server.'));
  const adminOnly = ['setup', 'panel', 'option', 'service', 'form', 'autoresponder'];
  if (adminOnly.includes(i.commandName) && !isAdmin(i)) return i.reply(eph('you need **manage server** for this.'));
  const sub = i.options.getSubcommand(false);
  const o = i.options;
  const s = db.settings;

  switch (i.commandName) {
    /* ───── setup ───── */
    case 'setup': {
      const map = [['category', 'categoryId'], ['staff-role', 'staffRoleId'], ['transcripts', 'transcriptChannelId'], ['logs', 'logChannelId'],
        ['vouches', 'vouchChannelId'], ['reviews', 'reviewChannelId'], ['payment-log', 'paymentLogChannelId'],
        ['order-log', 'orderLogChannelId'], ['info-channel', 'infoChannelId']];
      for (const [opt, key] of map) {
        const v = o.get(opt);
        if (v) s[key] = v.value;
      }
      if (o.getInteger('max-tickets')) s.maxTickets = o.getInteger('max-tickets');
      if (o.getString('currency')) s.currency = o.getString('currency').slice(0, 3);
      save(); refreshPanel();
      return i.reply({ flags: EPH, embeds: [emb('⚙️ ticket settings').setDescription([
        `**ticket category:** ${chMention(s.categoryId)}`, `**staff role:** ${s.staffRoleId ? `<@&${s.staffRoleId}>` : '`not set`'}`,
        `**transcripts:** ${chMention(s.transcriptChannelId)}`, `**logs:** ${chMention(s.logChannelId)}`,
        `**vouches:** ${chMention(s.vouchChannelId)}`, `**reviews:** ${chMention(s.reviewChannelId)}`,
        `**payment log:** ${chMention(s.paymentLogChannelId)}`, `**order log:** ${chMention(s.orderLogChannelId)}`,
        `**info channel:** ${chMention(s.infoChannelId)}`, `**max tickets/user:** ${s.maxTickets}`, `**currency:** ${s.currency}`,
      ].join('\n'))] });
    }

    /* ───── panel ───── */
    case 'panel': {
      if (sub === 'send') {
        if (!db.mainOptions.length) return say(i, 'add at least one option first with /option add.');
        const ch = o.getChannel('channel') || i.channel;
        const m = await ch.send(panelPayload()).catch(() => null);
        if (!m) return say(i, "i can't send messages in that channel.");
        s.panelRef = { channelId: ch.id, messageId: m.id }; save();
        return say(i, `panel posted in ${ch}. changes to options/text now update it automatically.`);
      }
      const target = sub === 'edit' ? s.panel : s.services;
      for (const k of ['title', 'description', 'placeholder', 'footer', 'image']) {
        let v = o.getString(k);
        if (v === null) continue;
        if (k === 'description') v = nl(v);
        if ((k === 'footer' || k === 'image') && v.toLowerCase() === 'none') v = null;
        target[k] = v;
      }
      const c = o.getString('color');
      if (c) {
        if (!/^#?[0-9a-f]{6}$/i.test(c)) return say(i, 'colour must be a hex code like #f7c6d9');
        target.color = c.startsWith('#') ? c : `#${c}`;
      }
      save(); await refreshPanel();
      return say(i, 'updated ✅');
    }

    /* ───── option / service ───── */
    case 'option':
    case 'service': {
      const isOpt = i.commandName === 'option';
      const list = isOpt ? db.mainOptions : db.services;
      if (sub === 'list') {
        return i.reply({ flags: EPH, embeds: [emb(isOpt ? 'main panel options' : 'services',
          list.map((x) => `${x.emoji || ''} **${x.label}** \`${x.id}\`${isOpt ? ` — ${x.type}` : ''}`).join('\n') || 'none')] });
      }
      if (sub === 'add') {
        if (list.length >= 25) return say(i, 'discord dropdowns hold a maximum of 25 options.');
        const label = o.getString('label'); const id = slug(label);
        if (!id) return say(i, 'that name is invalid.');
        if (list.some((x) => x.id === id)) return say(i, `\`${id}\` already exists.`);
        const emoji = o.getString('emoji');
        if (emoji && !isEmoji(emoji)) return say(i, 'that emoji is invalid. use a normal emoji or a custom one like `<:name:123456789>`.');
        const item = { id, label: label.slice(0, 100), emoji: emoji || (isOpt ? '🍪' : '🎀'), description: o.getString('description') };
        if (isOpt) item.type = o.getString('type') || 'ticket';
        list.push(item); save(); await refreshPanel();
        return say(i, `added **${item.label}** ✅ ${isOpt ? '' : '(it uses the order form — change it with /form add key:' + id + ')'}`);
      }
      if (sub === 'remove') {
        const id = o.getString('id'); const idx = list.findIndex((x) => x.id === id);
        if (idx < 0) return say(i, "couldn't find that one. pick it from the autocomplete list.");
        if (isOpt && list.length === 1) return say(i, "you can't remove the last panel option.");
        list.splice(idx, 1); save(); await refreshPanel();
        return say(i, 'removed ✅');
      }
      break;
    }

    /* ───── form ───── */
    case 'form': {
      const key = slug(o.getString('key') || '');
      if (sub === 'list') {
        const f = db.forms[key];
        const body = (f || []).map((q, n) => `**${n + 1}.** ${q.label} — _${q.style}${q.required === false ? ', optional' : ''}_`).join('\n');
        return i.reply({ flags: EPH, embeds: [emb(`form: ${key}`, f ? body || 'no questions (ticket opens without a form)' : 'no custom form — falls back to the order/default form')] });
      }
      if (sub === 'reset') { delete db.forms[key]; save(); return say(i, 'form reset ✅'); }
      if (sub === 'add') {
        db.forms[key] ||= [];
        if (db.forms[key].length >= 5) return say(i, 'discord forms allow max **5** questions.');
        db.forms[key].push({
          label: o.getString('label').slice(0, 45), style: o.getString('style') || 'short',
          required: o.getBoolean('required') ?? true, placeholder: o.getString('placeholder') || '',
        });
        save(); return say(i, `question added to \`${key}\` ✅`);
      }
      if (sub === 'remove') {
        const n = o.getInteger('number') - 1;
        if (!db.forms[key] || !db.forms[key][n]) return say(i, 'no question with that number.');
        db.forms[key].splice(n, 1); save(); return say(i, 'removed ✅');
      }
      break;
    }

    /* ───── autoresponder ───── */
    case 'autoresponder': {
      if (o.getString('message')) s.autoResponder.message = nl(o.getString('message'));
      if (o.getBoolean('enabled') !== null) s.autoResponder.enabled = o.getBoolean('enabled');
      save();
      return i.reply({ flags: EPH, embeds: [emb(`auto responder — ${s.autoResponder.enabled ? 'on' : 'off'}`, s.autoResponder.message)] });
    }

    /* ───── ticket ───── */
    case 'ticket': {
      if (sub === 'close') {
        const t = await needTicket(i, false); if (!t) return;
        if (!isStaff(i.member) && i.user.id !== t.userId) return say(i, "you can't close this ticket.");
        await i.reply({ embeds: [emb(null, '🔒 closing ticket…')] });
        return closeTicket(i.channel, i.user, o.getString('reason'));
      }
      const t = await needTicket(i, true); if (!t) return;
      if (sub === 'claim' || sub === 'unclaim') {
        const err = await doClaim(i.channel, i.member, sub === 'claim');
        if (err) return say(i, err);
        return i.reply({ embeds: [emb(null, sub === 'claim' ? `🙋 ticket claimed by ${i.user}` : '↩️ ticket unclaimed')] });
      }
      if (sub === 'add' || sub === 'remove') {
        const u = o.getUser('user');
        if (sub === 'add') await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
        else await i.channel.permissionOverwrites.delete(u.id);
        return i.reply({ embeds: [emb(null, sub === 'add' ? `➕ ${u} was added to the ticket` : `➖ ${u} was removed from the ticket`)] });
      }
      if (sub === 'rename') {
        await i.channel.setName(slug(o.getString('name')) || i.channel.name);
        return say(i, 'renamed ✅');
      }
      if (sub === 'transcript') {
        await i.deferReply({ flags: EPH });
        const tr = await buildTranscript(i.channel);
        return i.editReply({ content: `📄 ${tr.count} messages`, files: [new AttachmentBuilder(tr.buffer, { name: tr.name })] });
      }
      break;
    }

    /* ───── queue ───── */
    case 'queue': {
      if (sub === 'view') {
        const list = queueSorted();
        const lines = list.slice(0, 25).map((q, n) => `**${n + 1}.** <#${q.channelId}> • <@${q.userId}> • ${q.service} • \`${q.status}\``);
        return i.reply({ flags: EPH, embeds: [emb('📋 order queue', lines.join('\n') || 'the queue is empty 🤍').setFooter({ text: `${list.length} in queue` })] });
      }
      if (sub === 'clear') {
        if (!isAdmin(i)) return say(i, 'you need **manage server** for this.');
        db.queue = []; save(); return say(i, 'queue cleared ✅');
      }
      if (sub === 'position') {
        const t = await needTicket(i, false); if (!t) return;
        const n = queueSorted().findIndex((q) => q.channelId === t.channelId);
        return say(i, n < 0 ? "this order isn't in the queue yet." : `your order is **#${n + 1}** in the queue (\`${db.queue.find((q) => q.channelId === t.channelId).status}\`).`);
      }
      const t = await needTicket(i, true); if (!t) return;
      if (sub === 'add') {
        const q = addToQueue(t, o.getString('note'));
        const pos = queueSorted().findIndex((x) => x.channelId === q.channelId) + 1;
        return i.reply({ embeds: [emb('📋 added to queue', `${`<@${t.userId}>`} your order is now **#${pos}** in the queue.`)] });
      }
      if (sub === 'remove') {
        db.queue = db.queue.filter((q) => q.channelId !== t.channelId); save();
        return say(i, 'removed from queue ✅');
      }
      if (sub === 'status') {
        const q = db.queue.find((x) => x.channelId === t.channelId) || addToQueue(t);
        q.status = o.getString('status');
        if (q.status === 'finished') db.queue = db.queue.filter((x) => x.channelId !== t.channelId);
        save();
        const done = q.status === 'finished';
        return i.reply({ content: `<@${t.userId}>`, embeds: [emb(done ? '✅ order finished!' : '📋 order update',
          done ? 'your order is complete! please leave a vouch with `/vouch` and a review with `/review` 🤍' : `your order status is now **${q.status}**.`)] });
      }
      break;
    }

    /* ───── payment ───── */
    case 'payment': {
      if (sub === 'methods') {
        return i.reply({ flags: EPH, embeds: [emb('💳 payment methods', db.paymentMethods.map((m) => `**${m.name}** — ${m.details}`).join('\n') || 'none set yet')] });
      }
      if (sub === 'method-add' || sub === 'method-remove') {
        if (!isAdmin(i)) return say(i, 'you need **manage server** for this.');
        if (sub === 'method-add') {
          db.paymentMethods.push({ name: o.getString('name'), details: o.getString('details') }); save();
          return say(i, 'payment method added ✅');
        }
        const before = db.paymentMethods.length;
        db.paymentMethods = db.paymentMethods.filter((m) => m.name !== o.getString('name')); save();
        return say(i, before === db.paymentMethods.length ? 'not found.' : 'removed ✅');
      }
      if (sub === 'log') {
        if (!isStaff(i.member)) return say(i, 'only staff can use this.');
        const total = db.payments.reduce((a, p) => a + p.amount, 0);
        const lines = db.payments.slice(-10).reverse().map((p) => `**#${p.id}** ${money(p.amount)} • <@${p.userId}> • ${p.method || 'n/a'} • ${ts(p.at, 'd')}`);
        return i.reply({ flags: EPH, embeds: [emb('💸 payment log', lines.join('\n') || 'no payments yet').setFooter({ text: `${db.payments.length} payments • total ${money(total)}` })] });
      }
      const t = await needTicket(i, true); if (!t) return;
      if (sub === 'request') {
        const amount = o.getNumber('amount');
        t.pendingPayment = { amount, method: o.getString('method'), note: o.getString('note') }; save();
        const e = emb('💸 payment request', `<@${t.userId}> please send **${money(amount)}**${o.getString('method') ? ` via **${o.getString('method')}**` : ''}.${o.getString('note') ? `\n\n${o.getString('note')}` : ''}`)
          .addFields({ name: 'accepted methods', value: db.paymentMethods.map((m) => `**${m.name}** — ${m.details}`).join('\n') || 'ask staff for payment details' })
          .setFooter({ text: 'press "i\'ve paid" once you have sent it' });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('pay:paid').setLabel("i've paid").setEmoji('💸').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('pay:confirm').setLabel('confirm payment (staff)').setEmoji('✅').setStyle(ButtonStyle.Success));
        return i.reply({ content: `<@${t.userId}>`, embeds: [e], components: [row] });
      }
      if (sub === 'confirm') {
        const p = recordPayment(t, i.user, o.getNumber('amount'), o.getString('method'));
        return i.reply({ embeds: [emb('✅ payment confirmed', `received **${money(p.amount)}**${p.method ? ` via ${p.method}` : ''}. thank you <@${t.userId}>! 🤍`)] });
      }
      break;
    }

    /* ───── order ───── */
    case 'order': {
      const t = await needTicket(i, true); if (!t) return;
      const price = o.getNumber('price');
      if (price !== null) t.price = price;
      t.orderConfirmed = true;
      const q = addToQueue(t);
      const pos = queueSorted().findIndex((x) => x.channelId === q.channelId) + 1;
      const e = emb(`🧾 order confirmed — #${t.id}`).addFields(
        { name: 'customer', value: `<@${t.userId}>`, inline: true },
        { name: 'service', value: t.label, inline: true },
        { name: 'price', value: t.price != null ? money(t.price) : 'tbd', inline: true },
        { name: 'payment', value: t.paid ? '✅ paid' : '⏳ unpaid', inline: true },
        { name: 'queue position', value: `#${pos}`, inline: true },
        { name: 'estimated delivery', value: o.getString('deadline') || 'tbd', inline: true },
      );
      if (t.answers[0]) e.addFields({ name: 'order details', value: (t.answers[0].a || '—').slice(0, 500) });
      if (o.getString('notes')) e.addFields({ name: 'notes', value: o.getString('notes').slice(0, 500) });
      e.setFooter({ text: `confirmed by ${i.user.username}` }).setTimestamp(); save();
      sendTo('orderLogChannelId', { embeds: [e] });
      return i.reply({ content: `<@${t.userId}>`, embeds: [e] });
    }

    /* ───── vouch / review ───── */
    case 'vouch': {
      const target = o.getUser('user');
      if (target.id === i.user.id) return say(i, "you can't vouch for yourself 🤍");
      if (target.bot) return say(i, "you can't vouch for a bot.");
      const rating = o.getInteger('rating'); const message = o.getString('message');
      const proof = o.getAttachment('proof');
      db.vouches.push({ fromId: i.user.id, targetId: target.id, rating, message, at: Date.now() }); save();
      const e = emb('✨ new vouch', `${stars(rating)}\n${message}`)
        .addFields({ name: 'for', value: `${target}`, inline: true }, { name: 'from', value: `${i.user}`, inline: true })
        .setThumbnail(i.user.displayAvatarURL()).setTimestamp().setFooter({ text: `vouch #${db.vouches.length}` });
      if (proof && proof.contentType && proof.contentType.startsWith('image/')) e.setImage(proof.url);
      const posted = await sendTo('vouchChannelId', { embeds: [e] });
      if (!posted) return i.reply({ embeds: [e] });
      return say(i, `thank you for vouching! 🤍 ${posted.url}`);
    }
    case 'vouches': {
      const u = o.getUser('user');
      const list = u ? db.vouches.filter((v) => v.targetId === u.id) : db.vouches;
      const avg = list.length ? (list.reduce((a, v) => a + v.rating, 0) / list.length).toFixed(2) : 'n/a';
      const e = emb(u ? `✨ vouches for ${u.username}` : '✨ server vouches').addFields(
        { name: 'total', value: String(list.length), inline: true }, { name: 'average', value: `${avg} ⭐`, inline: true });
      const recent = list.slice(-5).reverse().map((v) => `${stars(v.rating)} — ${v.message.slice(0, 100)} (<@${v.fromId}>)`).join('\n');
      if (recent) e.addFields({ name: 'recent', value: recent });
      return i.reply({ embeds: [e] });
    }
    case 'review': {
      await postReview(i.user, { rating: o.getInteger('rating'), comment: o.getString('comment'), service: o.getString('service') });
      return say(i, 'thank you for your review! 🌸');
    }
  }
}

/* ═══════════════════════════ COMPONENT HANDLERS ═══════════════════════════ */

async function handleAuto(i) {
  const f = String(i.options.getFocused()).toLowerCase();
  let list = [];
  if (i.commandName === 'option') list = db.mainOptions.map((x) => [x.label, x.id]);
  else if (i.commandName === 'service') list = db.services.map((x) => [x.label, x.id]);
  else if (i.commandName === 'form') list = formKeys().map((k) => [k, k]);
  else if (i.commandName === 'payment') list = db.paymentMethods.map((m) => [m.name, m.name]);
  await i.respond(list.filter(([n]) => n.toLowerCase().includes(f)).slice(0, 25).map(([name, value]) => ({ name, value })));
}

async function handleSelect(i) {
  if (i.customId === 'panel:main') {
    const option = db.mainOptions.find((x) => x.id === i.values[0]);
    if (!option) { await say(i, 'that option no longer exists.'); return i.message.edit(panelPayload()).catch(() => {}); }
    if (option.type === 'services') {
      if (!db.services.length) return say(i, 'no services are available right now.');
      await i.reply({ ...servicesPayload(), flags: EPH });
    } else {
      await startTicket(i, option, null);
    }
    return i.message.edit(panelPayload()).catch(() => {}); // resets the dropdown so it can be re-used
  }
  if (i.customId === 'panel:service') {
    const service = db.services.find((x) => x.id === i.values[0]);
    if (!service) return say(i, 'that service no longer exists.');
    const option = db.mainOptions.find((x) => x.type === 'services') || { id: 'order', label: 'order', type: 'services' };
    return startTicket(i, option, service);
  }
}

async function handleButton(i) {
  const id = i.customId;

  if (id.startsWith('review:open:')) {
    const m = new ModalBuilder().setCustomId(`review:submit:${id.split(':')[2]}`).setTitle('leave a review').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('rating').setLabel('rating (1-5)').setStyle(TextInputStyle.Short).setMaxLength(1).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('comment').setLabel('how was your experience?').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true)));
    return i.showModal(m);
  }

  const t = db.tickets[i.channelId];
  if (!t || t.status !== 'open') return say(i, 'this ticket is no longer active.');

  if (id === 'ticket:claim') {
    if (!isStaff(i.member)) return say(i, 'only staff can claim tickets.');
    const err = await doClaim(i.channel, i.member, true);
    if (err) return say(i, err);
    return i.reply({ embeds: [emb(null, `🙋 ticket claimed by ${i.user}`)] });
  }
  if (id === 'ticket:close') {
    if (!isStaff(i.member) && i.user.id !== t.userId) return say(i, "you can't close this ticket.");
    return i.reply({ flags: EPH, content: 'are you sure you want to close this ticket?', components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:closeyes').setLabel('yes, close').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('ticket:closeno').setLabel('cancel').setStyle(ButtonStyle.Secondary))] });
  }
  if (id === 'ticket:closeno') return i.update({ content: 'cancelled.', components: [] });
  if (id === 'ticket:closeyes') {
    await i.update({ content: '🔒 closing…', components: [] });
    return closeTicket(i.channel, i.user, 'closed with button');
  }
  if (id === 'pay:paid') {
    if (i.user.id !== t.userId) return say(i, 'only the customer can press this.');
    return i.reply({ content: db.settings.staffRoleId ? `<@&${db.settings.staffRoleId}>` : undefined, embeds: [emb(null, `💸 ${i.user} says they've sent the payment. staff please confirm it!`)] });
  }
  if (id === 'pay:confirm') {
    if (!isStaff(i.member)) return say(i, 'only staff can confirm payments.');
    if (!t.pendingPayment) return say(i, 'there is no pending payment request.');
    const p = recordPayment(t, i.user, t.pendingPayment.amount, t.pendingPayment.method);
    return i.update({ components: [], embeds: [emb('✅ payment confirmed', `received **${money(p.amount)}**. thank you <@${t.userId}>! 🤍`)] });
  }
}

async function handleModal(i) {
  if (i.customId.startsWith('form:')) {
    const [, optId, svcId] = i.customId.split(':');
    const option = db.mainOptions.find((x) => x.id === optId) || { id: optId, label: optId, type: 'ticket' };
    const service = svcId === '-' ? null : db.services.find((x) => x.id === svcId) || { id: svcId, label: svcId };
    const answers = resolveForm(option, service).slice(0, 5).map((q, n) => {
      let a = ''; try { a = i.fields.getTextInputValue('q' + n); } catch { /* form changed */ }
      return { q: q.label, a };
    });
    await i.deferReply({ flags: EPH });
    return createTicket(i, option, service, answers);
  }
  if (i.customId.startsWith('review:submit:')) {
    const rating = parseInt(i.fields.getTextInputValue('rating'), 10);
    if (!(rating >= 1 && rating <= 5)) return i.reply(eph('rating must be a number from 1 to 5.'));
    const tk = Object.values(db.tickets).find((x) => x.id === i.customId.split(':')[2]);
    await postReview(i.user, { rating, comment: i.fields.getTextInputValue('comment'), service: tk ? tk.label : null, ticketId: tk ? tk.id : null });
    return i.reply(eph('thank you for your review! 🌸'));
  }
}

/* ═══════════════════════════ BOOT ═══════════════════════════ */

client.on('interactionCreate', async (i) => {
  try {
    if (i.isChatInputCommand()) await handleCommand(i);
    else if (i.isAutocomplete()) await handleAuto(i);
    else if (i.isStringSelectMenu()) await handleSelect(i);
    else if (i.isButton()) await handleButton(i);
    else if (i.isModalSubmit()) await handleModal(i);
  } catch (err) {
    console.error(err);
    const msg = { content: 'something went wrong, please try again.', flags: EPH };
    if (i.replied || i.deferred) i.followUp(msg).catch(() => {});
    else if (i.reply) i.reply(msg).catch(() => {});
  }
});

// if a ticket channel is deleted manually, mark it closed and drop it from the queue
client.on('channelDelete', (ch) => {
  const t = db.tickets[ch.id];
  if (t && t.status === 'open') { t.status = 'closed'; t.closeReason = 'channel deleted'; }
  db.queue = db.queue.filter((q) => q.channelId !== ch.id);
  save();
});

client.once('ready', async () => {
  await client.application.commands.set(commands, process.env.GUILD_ID || undefined);
  console.log(`✅ ${client.user.tag} is online • ${commands.length} commands registered`);
});

client.login(process.env.TOKEN);
