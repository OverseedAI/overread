// Collect visible text from the live DOM. Keeping the original text nodes lets
// Follow and double-click seeking use the same words that go to narration.
(() => {
  if (globalThis.overreadBlocks) return;

  const controls =
    "script,style,noscript,template,textarea,input,button,select,svg,canvas,iframe,[hidden],[inert],[data-overread-player]";
  const excluded = [
    "nav,footer,aside,dialog,form,figcaption",
    "[aria-hidden=true],[role=navigation],[role=banner],[role=contentinfo]",
    "[role=complementary],[role=dialog],[role=menu],[role=toolbar],[role=button]",
    "[contenteditable]:not([contenteditable=false])",
    "[itemprop~=author],[itemprop~=datePublished],[itemprop~=dateModified]",
  ].join(",");
  const noise = [
    /\b(?:ads?|advert(?:s|isements?)?|sponsor(?:ed)? (?:promo|banner|block)|promotion|promo block)\b/,
    /\b(?:byline|author (?:box|bio|info)|(?:post|article|story|entry) (?:meta|actions|tools))\b/,
    /\b(?:breadcrumbs?|site (?:header|footer|nav)|side ?bar|pagination|table of contents|toc)\b/,
    /\b(?:related|read next|more stories|recommended|recommendations|comments?|replies)\b/,
    /\b(?:share|sharing|social (?:links|media|buttons)|newsletter|subscribe|subscription (?:box|form)|sign up|signup)\b/,
    /\b(?:cookie (?:banner|notice|consent)|sr only|visually hidden|screen reader only)\b/,
  ];
  const prose =
    /(?:^| )(?:(?:article|story|post|entry|markdown|blog) (?:body|content|text)|prose|rich text)(?: |$)/;
  const headings = "h1,h2,h3,h4,h5,h6,[role=heading]";
  const headline = 'h1,[role="heading"][aria-level="1"]';
  const article = 'article,[role="article"]';
  const main = 'main,[role="main"]';
  const articleBody = '[itemprop~="articleBody" i]';
  const landmarks = [main, articleBody].join(",");
  const anchors = [headings, "a"].join(",");
  const container = [article, main, articleBody, "section,div,body,td"].join(
    ",",
  );
  const block = [
    container,
    headings,
    "header,p,blockquote,pre,li,dt,dd,th,summary,address,figcaption,[data-read]",
  ].join(",");

  // Bound the signals to words, so "ad" doesn't exclude "adventure" or "read".
  function hints(el) {
    // Anchor IDs often come from the prose (e.g. "comments-in-code").
    // Still check classes so visually hidden permalink labels stay silent.
    return [
      el.id && !el.matches(anchors) ? el.id : "",
      el.getAttribute("class"),
      el.getAttribute("data-testid"),
      el.getAttribute("aria-label"),
    ]
      .join(" ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }
  function isClutter(el) {
    if (el.matches(excluded)) return true;
    if (el.matches(landmarks)) return false;
    if (el.matches("time") && !el.closest("p,li,blockquote")) return true;
    const label = hints(el);
    return (
      label &&
      !prose.test(label) &&
      noise.some((pattern) => pattern.test(label))
    );
  }

  function visible(el) {
    // display:contents has no box of its own, even when its text is visible.
    while (
      el &&
      !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    ) {
      const style = getComputedStyle(el);
      if (style.display !== "contents" || style.visibility !== "visible")
        return false;
      el = el.parentElement;
    }
    return !!el;
  }

  function collect(root, range, reader) {
    const automatic = !range && !reader;
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (range && !range.intersectsNode(node))
            return NodeFilter.FILTER_REJECT;
          if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
          if (node.matches(controls) || (automatic && isClutter(node)))
            return NodeFilter.FILTER_REJECT;
          return node.matches("br,hr")
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        },
      },
    );
    const blocks = [];
    let node, current;
    while ((node = walker.nextNode())) {
      if (node.nodeType !== Node.TEXT_NODE) {
        current = null;
        continue;
      }
      const parent = node.parentElement;
      if (reader && !range && !parent.closest("[data-read]")) continue;
      const start = range?.startContainer === node ? range.startOffset : 0;
      const end = range?.endContainer === node ? range.endOffset : node.length;
      const raw = node.data.slice(start, end);
      if (!raw.trim()) {
        if (current) current.text += " ";
        continue;
      }
      if (!visible(parent)) continue;
      const el = parent.closest(block) || root;
      if (current?.el !== el) {
        current = { el, text: "", runs: [], linked: 0 };
        blocks.push(current);
      }
      current.runs.push({ node, start, offset: current.text.length });
      current.text += raw;
      if (parent.closest("a[href]")) current.linked += raw.trim().length;
    }
    return blocks;
  }

  function priority(el, candidate) {
    const label = hints(el);
    let weight = el === document.body ? 0.8 : 1;
    if (el.matches(articleBody)) weight = 3;
    else if (prose.test(label)) weight = 1.8;
    else if (el.matches(article)) weight = 1.55;
    else if (el.matches(main)) weight = 1.12;
    if (el.closest(main)) weight *= 1.15;
    if (candidate.headline) weight *= 1.2;
    if (
      /\b(?:teaser|(?:post|article|story) (?:card|preview))\b/.test(label) ||
      (candidate.linkedHeading && !candidate.headline && el.matches(article))
    )
      weight *= 0.35;
    return weight;
  }

  // Give paragraphs a vote for each enclosing region, strongest nearby.
  // Link-heavy cards carry little weight. Stop at article boundaries so that
  // ten teaser cards cannot collectively outscore the story they surround.
  function choose(blocks) {
    const scores = new Map();
    const pageTitle = document.title.toLowerCase().replace(/\s+/g, " ");
    for (const b of blocks) {
      const text = b.text.trim();
      const density = Math.min(1, b.linked / text.length);
      const heading = b.el.matches(headings);
      const primary = b.el.matches(headline) && density < 0.85;
      const title = primary && text.toLowerCase().replace(/\s+/g, " ");
      const titleMatch =
        title && title.length >= 6 && pageTitle.includes(title);
      const punctuation = Math.min(
        6,
        text.match(/[.,;:!?。！？]/g)?.length || 0,
      );
      const value =
        (Math.min(text.length, 1200) +
          punctuation * 18 +
          (b.el.matches("p,blockquote") ? 25 : 0)) *
        (1 - density) ** 2;
      let depth = 0;
      for (let el = b.el; el; el = el.parentElement) {
        if (!el.matches(container)) continue;
        let candidate = scores.get(el);
        if (!candidate) {
          candidate = { score: 0, titleLength: 0 };
          scores.set(el, candidate);
        }
        candidate.score += value / (1 + depth * 0.4);
        candidate.hasText ||= !heading;
        candidate.headline ||= primary;
        if (titleMatch)
          candidate.titleLength = Math.max(candidate.titleLength, title.length);
        candidate.linkedHeading ||= heading && density >= 0.85;
        if (el.matches(article)) break;
        depth++;
      }
    }
    // Infinite-scroll feeds can append a much longer article below the one
    // the user opened. Rank regions inside the matching story when possible.
    let current,
      matchedLength = 0;
    for (const [el, candidate] of scores) {
      if (
        candidate.titleLength > matchedLength &&
        candidate.hasText &&
        el.matches(article)
      ) {
        current = el;
        matchedLength = candidate.titleLength;
      }
    }
    let best,
      highest = -1;
    for (const [el, candidate] of scores) {
      if (!candidate.hasText) continue;
      if (current && el.closest(article) !== current) continue;
      const score = candidate.score * priority(el, candidate);
      if (score > highest) {
        highest = score;
        best = el;
      }
    }
    return best;
  }

  function hasProse(b) {
    return b.el.matches("p,blockquote") && b.text.trim().length >= 40;
  }

  function endsStory({ el, text }, i, story) {
    if (!i || !el.matches(headings)) return false;
    const label = text.trim();
    if (
      /^(?:related (?:stories|articles|posts)|recommended (?:stories|articles)|you (?:may|might) also like|comments(?: \(\d+\))?|join (?:our|the) .*newsletter|more from .+)$/i.test(
        label,
      )
    )
      return true;
    return (
      /^(?:contributors|authors|tags)$/i.test(label) &&
      !story.slice(i + 1).some(hasProse)
    );
  }

  function articleBlocks(blocks) {
    const usable = blocks.filter(({ el, text, linked }) => {
      const line = text.trim();
      if (!/[\p{L}\p{N}]/u.test(line)) return false;
      if (el.matches("header") && /^by\s/i.test(line) && line.length < 100)
        return false;
      if (linked >= line.length * 0.85 && !el.matches(headings)) return false;
      if (
        line.length < 130 &&
        /^(?:follow (?:us\b|@)|share (?:this|on)\b|sign up for\b|subscribe (?:to|now)\b|\d+ min(?:ute)?s? read$)/i.test(
          line,
        )
      )
        return false;
      return true;
    });
    const region = choose(usable);
    if (!region) return [];
    const scope = region.closest(article);
    const marked = region.closest(articleBody);
    // Some publishers mark every section of one article as articleBody.
    // Include the siblings in source order, without including the outer shell.
    const root = marked ? scope || marked.parentElement : region;
    const here = usable.filter(
      ({ el }) => root.contains(el) && el.closest(article) === scope,
    );
    const declared = here.filter(({ el }) => el.closest(articleBody));
    let story = declared.length ? declared : here;

    const heading = story.findIndex(({ el }) => el.matches(headline));
    if (heading > 0 && !story.slice(0, heading).some(hasProse))
      story = story.slice(heading);
    if (heading === -1 && story.length) {
      // The headline is often a sibling of articleBody, just above the prose.
      const parent = scope || region.closest(main) || region.parentElement;
      const before = usable.slice(0, usable.indexOf(story[0]));
      let title = before.findLast(
        ({ el }) =>
          el.matches(headline) &&
          parent?.contains(el) &&
          el.closest(article) === scope,
      );
      // A main heading can sit immediately outside the article element.
      const previous = before.at(-1)?.el;
      if (
        !title &&
        scope &&
        previous?.matches(headline) &&
        !previous.closest(article) &&
        scope.closest(main)?.contains(previous)
      )
        title = before.at(-1);
      if (title) story.unshift(title);
    }
    const end = story.findIndex(endsStory);
    return end < 0 ? story : story.slice(0, end);
  }

  globalThis.overreadBlocks = (root, range, reader) => {
    const blocks = collect(root, range, reader);
    return range || reader ? blocks : articleBlocks(blocks);
  };
})();
