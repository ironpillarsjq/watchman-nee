(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const timeline = timelineData;
  const periods = timeline.periods;
  const palette = ['#885133', '#3d6a55', '#926032', '#4d607d'];
  const start = periods[0].from;
  const end = periods[periods.length - 1].to;
  const duration = end - start;
  const scales = [1, 2, 4, 8, 16, 32];
  const events = periods.flatMap((period, index) =>
    period.events.map(event => ({ ...event, period: period.title, color: palette[index % palette.length] }))
  ).sort((left, right) => left.at - right.at);
  const eventById = new Map(events.map(event => [event.id, event]));
  const viewport = byId('viewport');
  const plot = byId('plot');
  const pan = byId('pan');
  const navigator = byId('navigator');
  const navigatorWindow = byId('navigator-window');
  const navigatorPeriods = [];
  const detail = byId('detail');
  const zoomIn = byId('zoom-in');
  const zoomOut = byId('zoom-out');
  const reset = byId('reset');
  const state = { level: 0, viewportWidth: 0, width: 0, padding: 0, pixelsPerYear: 0 };
  let selected;
  let drag;
  let lastWheel = -Infinity;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clamp(value, lower, upper) {
    return Math.min(Math.max(value, lower), upper);
  }

  function pixelAt(year) {
    return state.padding + (year - start) * state.pixelsPerYear;
  }

  function yearAt(pixel) {
    return start + (pixel - state.padding) / state.pixelsPerYear;
  }

  function position(node, left, top) {
    node.style.left = left + 'px';
    if (top !== undefined) node.style.top = top + 'px';
  }

  function render() {
    state.viewportWidth = viewport.clientWidth;
    state.padding = state.viewportWidth < 550 ? 19 : 43;
    const axisWidth = state.viewportWidth * scales[state.level];
    state.pixelsPerYear = (axisWidth - state.padding * 2) / duration;

    const overview = state.level === 0;
    // Keep room for the horizontal scrollbar when the layout needs to widen.
    const availableHeight = viewport.offsetHeight - 12;
    const compactRows = availableHeight < 380 || state.viewportWidth < 550;
    const previews = state.level >= 2 && !compactRows;
    const compact = state.viewportWidth < 550;
    const cardWidth = previews ? (compact ? 174 : 220) : (compact ? 104 : 165);
    const cardHeight = compactRows ? 46 : previews ? 112 : compact ? 71 : 68;
    const gapAbove = compactRows ? 18 : 25;
    const gapBelow = compactRows ? 30 : 37;
    const topSpace = compactRows ? 26 : 49;
    const bottomSpace = compactRows ? 29 : 51;
    const minStep = cardHeight + (compactRows ? 7 : 12);
    const highlights = events.filter(event => event.key);
    const visible = overview && highlights.length ? highlights : events;

    const laneLimit = Math.max(1, Math.floor((availableHeight - topSpace - bottomSpace) / minStep));
    const cards = layoutTimelineCards(visible, axisWidth, cardWidth, laneLimit, pixelAt, clamp);
    const rowsAbove = Math.max(1, ...cards.filter(item => item.above).map(item => item.row + 1));
    const rowsBelow = Math.max(0, ...cards.filter(item => !item.above).map(item => item.row + 1));
    const rowCount = rowsAbove + rowsBelow;
    const minHeight = topSpace + bottomSpace + rowCount * minStep;
    state.width = Math.max(axisWidth, ...cards.map(item => item.left + cardWidth + 7));
    const fragment = document.createDocumentFragment();

    plot.style.width = state.width + 'px';
    plot.classList.toggle('compact-rows', compactRows);
    // Use spare viewport height for card spacing before adding outer margins.
    const extraHeight = Math.max(0, plot.clientHeight - minHeight);
    const step = minStep + Math.min(24, extraHeight / rowCount);
    const outerSpace = (extraHeight - (step - minStep) * rowCount) / 2;
    const axisY = outerSpace + topSpace + rowsAbove * step;
    plot.style.setProperty('--axis-y', axisY + 'px');
    plot.style.setProperty('--event-width', cardWidth + 'px');
    plot.style.setProperty('--event-height', cardHeight + 'px');

    const tickStep = [1, 2, 5, 10, 20, 25, 50].find(years => years * state.pixelsPerYear >= 65) || 50;
    const firstTick = Math.ceil(start / tickStep) * tickStep;
    for (let year = firstTick; year < end; year += tickStep) {
      const guide = element('div', 'guide');
      const tick = element('div', 'year-tick', year);
      position(guide, pixelAt(year));
      position(tick, pixelAt(year));
      guide.setAttribute('aria-hidden', 'true');
      fragment.append(guide, tick);
    }

    const axis = element('div', 'axis-line');
    position(axis, state.padding);
    axis.style.width = axisWidth - state.padding * 2 + 'px';
    axis.setAttribute('aria-hidden', 'true');
    fragment.append(axis);

    periods.forEach((period, index) => {
      const left = pixelAt(period.from);
      const band = element('div', 'period-band');
      band.style.width = Math.max(1, pixelAt(period.to) - left - 2) + 'px';
      band.style.setProperty('--period-color', palette[index % palette.length]);
      band.setAttribute('aria-hidden', 'true');
      position(band, left);
      fragment.append(band);
    });

    for (const item of cards) {
      const { event, x, left, above, row } = item;
      const top = above ? axisY - gapAbove - cardHeight - row * step : axisY + gapBelow + row * step;

      if (event.range) {
        const bar = element('div', 'duration');
        position(bar, pixelAt(event.range[0]));
        bar.style.width = Math.max(3, pixelAt(event.range[1]) - pixelAt(event.range[0])) + 'px';
        bar.style.setProperty('--period-color', event.color);
        bar.setAttribute('aria-hidden', 'true');
        fragment.append(bar);
      }

      const stem = element('div', 'stem');
      const cardEdge = above ? top + cardHeight : top;
      position(stem, x, above ? cardEdge : axisY);
      stem.style.height = (above ? axisY - top - cardHeight : top - axisY) + 'px';
      stem.setAttribute('aria-hidden', 'true');
      fragment.append(stem);
      const connection = clamp(x, left + 5, left + cardWidth - 5);
      if (connection !== x) {
        const connector = element('div', 'stem stem-connector');
        position(connector, Math.min(x, connection), cardEdge + (above ? 0 : -1));
        connector.style.width = Math.abs(connection - x) + 'px';
        connector.setAttribute('aria-hidden', 'true');
        fragment.append(connector);
      }

      const card = element('button', 'event-card');
      card.dataset.event = event.id;
      card.type = 'button';
      card.setAttribute('aria-haspopup', 'dialog');
      card.setAttribute('aria-expanded', String(selected === event.id && detail.open));
      card.title = event.date + ' · ' + event.title;
      card.setAttribute('aria-label', event.date + ' ' + event.title + '，查看正文和证据');
      card.style.setProperty('--period-color', event.color);
      position(card, left, top);
      card.append(element('span', 'event-date', event.date), element('span', 'event-title', event.title));
      if (previews) card.append(element('span', 'event-summary', event.summary));

      const pin = element('button', 'point');
      pin.type = 'button';
      pin.dataset.event = event.id;
      pin.tabIndex = -1;
      pin.setAttribute('aria-label', card.getAttribute('aria-label'));
      pin.title = card.title;
      pin.style.setProperty('--period-color', event.color);
      position(pin, x);
      fragment.append(pin, card);
    }

    plot.replaceChildren(fragment);
    viewport.classList.toggle('can-pan', state.width > state.viewportWidth);
    zoomIn.disabled = state.level === scales.length - 1;
    zoomOut.disabled = overview;
    byId('zoom-value').textContent = scales[state.level] + '×';
    byId('display-count').textContent = overview ? '全程概览 · ' + visible.length + ' 个关键事件'
      : '全部 ' + events.length + ' 个事件';
    periods.forEach((period, index) => {
      const segment = navigatorPeriods[index];
      segment.style.left = pixelAt(period.from) / state.width * 100 + '%';
      segment.style.width = (pixelAt(period.to) - pixelAt(period.from)) / state.width * 100 + '%';
    });
  }

  function updateNavigator() {
    const scrollWidth = viewport.scrollWidth;
    const maxScroll = Math.max(0, scrollWidth - viewport.clientWidth);
    const left = maxScroll ? viewport.scrollLeft / scrollWidth : 0;
    navigatorWindow.style.left = left * 100 + '%';
    navigatorWindow.style.width = Math.min(100, 100 * viewport.clientWidth / scrollWidth) + '%';
    pan.value = maxScroll ? Math.round(viewport.scrollLeft / maxScroll * 1000) : 0;
    pan.disabled = maxScroll === 0;
    reset.disabled = state.level === 0 && viewport.scrollLeft === 0;

    const from = Math.floor(clamp(yearAt(viewport.scrollLeft), start, end - 1));
    const to = Math.ceil(Math.min(end, yearAt(viewport.scrollLeft + viewport.clientWidth))) - 1;
    const range = from === to ? from + ' 年' : from + '–' + to;
    byId('window-range').textContent = range;
    pan.setAttribute('aria-valuetext', range);
  }

  function zoomTo(level, viewportX = viewport.clientWidth / 2, year = yearAt(viewport.scrollLeft + viewportX)) {
    state.level = clamp(level, 0, scales.length - 1);
    render();
    viewport.scrollLeft = pixelAt(year) - viewportX;
    updateNavigator();
  }

  function focusPeriod(index) {
    const period = periods[index];
    const targetScale = .88 * duration / (period.to - period.from);
    let level = scales.findLastIndex(scale => scale <= targetScale);
    level = Math.max(level, 1);
    zoomTo(level, viewport.clientWidth / 2, (period.from + period.to) / 2);
    viewport.focus({ preventScroll: true });
  }

  function openEvent(id) {
    const event = eventById.get(id);
    if (!event) return;
    selected = id;
    byId('detail-period').textContent = event.period;
    byId('detail-date').textContent = event.date;
    byId('detail-title').textContent = event.title;
    byId('detail-body').innerHTML = event.description;
    byId('detail-evidence').innerHTML = event.evidence;
    plot.querySelector('.event-card[data-event="' + id + '"]').setAttribute('aria-expanded', 'true');
    detail.showModal();
    detail.scrollTop = 0;
  }

  plot.addEventListener('click', event => {
    const button = event.target.closest('button[data-event]');
    if (button) openEvent(button.dataset.event);
  });

  detail.addEventListener('close', () => {
    const card = plot.querySelector('.event-card[data-event="' + selected + '"]');
    if (card) {
      card.setAttribute('aria-expanded', 'false');
      card.focus({ preventScroll: true });
    }
    selected = undefined;
  });

  detail.addEventListener('click', event => {
    if (event.target === detail && event.clientX < detail.getBoundingClientRect().left) detail.close();
  });

  zoomIn.addEventListener('click', () => zoomTo(state.level + 1));
  zoomOut.addEventListener('click', () => zoomTo(state.level - 1));
  reset.addEventListener('click', () => zoomTo(0, state.padding, start));
  viewport.addEventListener('keydown', event => {
    if (event.key === '+' || event.key === '=') zoomTo(state.level + 1);
    else if (event.key === '-') zoomTo(state.level - 1);
    else return;
    event.preventDefault();
    viewport.focus({ preventScroll: true });
  });

  function zoomWithWheel(event) {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    const nextLevel = state.level + (event.deltaY < 0 ? 1 : -1);
    if (nextLevel < 0 || nextLevel >= scales.length) return;
    const now = performance.now();
    if (now - lastWheel < 135) return;
    lastWheel = now;
    const surface = event.currentTarget;
    const bounds = surface.getBoundingClientRect();
    const pointerX = event.clientX - bounds.left;
    if (surface === navigator) {
      const fraction = clamp(pointerX / bounds.width, 0, 1);
      const year = clamp(yearAt(fraction * viewport.scrollWidth), start, end);
      zoomTo(nextLevel, fraction * viewport.clientWidth, year);
    } else {
      zoomTo(nextLevel, pointerX);
    }
  }

  viewport.addEventListener('wheel', zoomWithWheel, { passive: false });
  navigator.addEventListener('wheel', zoomWithWheel, { passive: false });

  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('button') ||
        state.width <= state.viewportWidth) return;
    drag = { id: event.pointerId, x: event.clientX, left: viewport.scrollLeft };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('dragging');
  });
  viewport.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) viewport.scrollLeft = drag.left + drag.x - event.clientX;
  });
  viewport.addEventListener('lostpointercapture', () => {
    drag = undefined;
    viewport.classList.remove('dragging');
  });

  pan.addEventListener('input', () => {
    viewport.scrollLeft = Number(pan.value) / 1000 * (viewport.scrollWidth - viewport.clientWidth);
  });
  viewport.addEventListener('scroll', updateNavigator, { passive: true });
  window.addEventListener('resize', () => zoomTo(state.level));

  const periodIndex = byId('period-index');
  for (const [index, period] of periods.entries()) {
    const color = palette[index % palette.length];
    const label = period.title.replace(/（\d{4}—\d{4}）$/, '');
    const dates = Math.floor(period.from) + '–' + (Math.ceil(period.to) - 1);
    const button = element('button', 'period');
    button.type = 'button';
    button.setAttribute('aria-label', '聚焦' + period.title);
    button.style.setProperty('--period-color', color);
    button.append(element('span', 'period-name', label), element('span', 'period-dates', dates));
    button.addEventListener('click', () => focusPeriod(index));
    periodIndex.append(button);

    const segment = element('div', 'navigator-period');
    segment.style.setProperty('--period-color', color);
    segment.setAttribute('aria-hidden', 'true');
    navigatorWindow.before(segment);
    navigatorPeriods.push(segment);
  }

  byId('year-heading').textContent = Math.floor(start) + ' — ' + (Math.ceil(end) - 1);
  const reviewed = byId('reviewed');
  if (timeline.reviewed) {
    reviewed.dateTime = timeline.reviewed;
    reviewed.textContent = '史料复核 ' + timeline.reviewed;
    reviewed.hidden = false;
  }
  byId('title').textContent = timeline.title;
  document.title = timeline.title;
  render();
  updateNavigator();
})();
