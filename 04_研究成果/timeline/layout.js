'use strict';

function layoutTimelineCards(visible, width, cardWidth, laneLimit, pixelAt, clamp) {
  const occupied = [];
  return visible.map(event => {
    const x = pixelAt(event.at);
    let left = clamp(x - cardWidth / 2, 7, width - cardWidth - 7);
    let lane = occupied.findIndex(right => left >= right + 10);
    if (lane === -1 && occupied.length < laneLimit) lane = occupied.length;
    if (lane === -1) {
      // Keep the marker at its real date but offset the label to avoid overlap.
      lane = occupied.indexOf(Math.min(...occupied));
      left = occupied[lane] + 10;
    }
    occupied[lane] = left + cardWidth;
    return { event, x, left, above: lane % 2 === 0, row: Math.floor(lane / 2) };
  });
}
