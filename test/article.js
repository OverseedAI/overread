import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const url = "https://fixture.invalid/";
const scripts = ["player.js", "article.js", "content.js"].map((name) =>
  fileURLToPath(new URL(`../${name}`, import.meta.url)),
);

const fixtures = [
  {
    name: "prefers the main article over an earlier teaser",
    html: `
      <article><p>Our ferry timetable changed this week.</p></article>
      <main><article>
        <h1>A garden for the whole block</h1>
        <p class="byline">Written by Mira Chen.</p>
        <p>The neighbors turned an empty lot into a garden after the city lent them tools.</p>
        <p>They built raised beds so everyone could reach the plants from the gravel path.</p>
        <h2>How to help</h2>
        <ul><li>Bring gloves on Saturday.</li><li>Water the seedlings before noon.</li></ul>
        <div class="advertisement"><p>Buy our new garden hose.</p></div>
        <div class="newsletter"><p>Sign up for weekly updates.</p></div>
        <div class="share"><a href="#share">Share this story.</a></div>
        <div class="related-posts"><article><a href="#tools">Read our guide to tools.</a></article></div>
        <section class="comments"><h2>Comments</h2><p>I want a plot next year.</p></section>
      </article></main>`,
    expected: [
      "A garden for the whole block",
      "The neighbors turned an empty lot into a garden after the city lent them tools.",
      "They built raised beds so everyone could reach the plants from the gravel path.",
      "How to help",
      "Bring gloves on Saturday.",
      "Water the seedlings before noon.",
    ].join(" "),
  },
  {
    name: "uses the page title to pick a short story among longer articles",
    html: `
      <title>A new station opens | Community News</title>
      <main>
        <article><h1>Community News</h1><p>Our local news highlights for the week.</p></article>
        <article>
          <h2><a href="/coast">Discover the coast</a></h2>
          <p>Our reporters have put together a special guide for anyone looking to head to the coast over the holidays. Read our seaside guide for memorable day trips, restaurants and places to stay.</p>
        </article>
        <article>
          <header><h1>A new
            station opens</h1><time>Today</time><span>By Jane Doe</span></header>
          <p>Service starts on Friday. The first train departs at noon.</p>
          <div class="related"><h2>Train travel</h2><p>Find another route across town.</p></div>
        </article>
        <article>
          <h1>More trains on weekends</h1>
          <p>Starting in September, the trains will run more frequently on Saturdays and Sundays. A revised schedule will be released soon.</p>
        </article>
      </main>`,
    expected:
      "A new station opens Service starts on Friday. The first train departs at noon.",
  },
  {
    name: "keeps linked section headings and prose with UI words in the IDs",
    html: `
      <main><h1>Reader</h1><div class="prose">
        <h2><a href="#setup">Setup</a></h2><p>Choose a voice from the list.</p>
        <h2 id="comments-in-code">Comments in code<a class="sr-only" href="#comments-in-code">Link to heading</a></h2>
        <p>Add a <a id="share" href="/examples">short description</a> of the feature.</p>
      </div></main>`,
    expected:
      "Reader Setup Choose a voice from the list. Comments in code Add a short description of the feature.",
  },
  {
    name: "finds prose in generic containers and keeps inline links",
    html: `
      <nav><a href="#home">Home</a> <a href="#trips">Trips</a></nav>
      <div><p>Book your next getaway with us.</p><a href="#offers">Browse deals</a></div>
      <div>
        <h1>Walking the old rail line</h1>
        <p>We followed the <a href="#map">valley trail map</a> from the station to the river.</p>
        <p>After the first bridge, the path climbs gently through a stand of cedar trees.</p>
        <p>We stopped at a bench to watch the rain pass before heading back to town.</p>
      </div>`,
    expected: [
      "Walking the old rail line",
      "We followed the valley trail map from the station to the river.",
      "After the first bridge, the path climbs gently through a stand of cedar trees.",
      "We stopped at a bench to watch the rain pass before heading back to town.",
    ].join(" "),
  },
  {
    name: "reads only the selected fragment from a separate sidebar",
    html: `
      <article><p>The town opened its outdoor pool on Monday.</p></article>
      <aside><p id="selection">The pool closes at dusk. Bring your own towel. Lockers are free.</p></aside>`,
    selection: "Bring your own towel.",
    expected: "Bring your own towel.",
  },
  {
    name: "reads a short article",
    html: `
      <article><h1>First snow</h1><p>Snow fell overnight. The roads reopened at noon.</p></article>`,
    expected: "First snow Snow fell overnight. The roads reopened at noon.",
  },
  {
    name: "uses the visible article body inside a larger shell",
    html: `
      <article>
        <div><p>Our shop now sells postcards and notebooks.</p></div>
        <div itemprop="articleBody">
          <p>The observatory opened its doors after sunset.</p>
          <p>Visitors took turns looking at Saturn through the telescope.</p>
        </div>
        <div><p>The museum cafe serves lunch every day.</p></div>
      </article>`,
    expected:
      "The observatory opened its doors after sunset. Visitors took turns looking at Saturn through the telescope.",
  },
  {
    name: "keeps a project guide and drops the surrounding controls and promotions",
    html: `
      <main>
        <div class="project-hero"><time>October 1</time> 2.9k</div>
        <article class="project-article">
          <h2>Project Description</h2>
          <div class="post-text-size-controls"><button>A-</button><button>A+</button></div>
          <a href="/repo">View on GitHub</a>
          <h1>Explore the tide pools</h1>
          <p>Take the <a href="/map">harbor path</a>, past the marina.</p>
          <h2>How to get there</h2>
          <ol><li>Follow the signs for the beach.</li><li>Turn left by the old pier.</li></ol>
          <h2>Final thoughts</h2>
          <p>Plan your visit around the tide.</p><hr>
          <p><em>Follow @trails for more weekend trips.</em></p>
          <div class="newsletter-inline"><h3>Join our weekly newsletter</h3><form>Enter email</form></div>
          <div class="sponsor-promo-block">Special thanks to our sponsor.</div>
          <section><h2>Contributors</h2><span>@trails</span>
            <div class="stat-value">100</div><div class="stat-label">Stars</div></section>
        </article>
        <div>Project ID 248</div>
      </main>`,
    expected:
      "Explore the tide pools Take the harbor path, past the marina. How to get there Follow the signs for the beach. Turn left by the old pier. Final thoughts Plan your visit around the tide.",
  },
  {
    name: "keeps the headline and multiple body sections without hidden copies",
    html: `
      <article>
        <header><h1>Back on the water</h1><span class="author-bio">By Andy</span><time>June 1</time></header>
        <section itemprop="articleBody"><p>The boat left the pier.</p></section>
        <div hidden>Hidden panel.</div>
        <div aria-hidden="true">Mobile copy.</div>
        <p style="display:none">Old version.</p>
        <section itemprop="articleBody"><h2>On deck</h2>
          <blockquote>Hold on tight.</blockquote><p>We watched gulls circling above the water as the boat picked up speed.</p>
        </section>
        <section class="related-posts"><h2>Next trip</h2><a href="/next">Read more.</a></section>
      </article>`,
    expected:
      "Back on the water The boat left the pier. On deck Hold on tight. We watched gulls circling above the water as the boat picked up speed.",
  },
  {
    name: "a long sidebar cannot drown out short prose or inline links",
    html: `
      <main>
        <div class="sidebar">${"<p>Our most popular hiking destinations this month.</p>".repeat(50)}</div>
        <div class="entry-content">
          <h1>Hiking plans</h1>
          <p>Over<strong>read</strong> can read <a href="/path">directions</a>.</p>
          <p style="visibility:hidden">Hidden copy</p><p style="opacity:0">Mobile copy</p>
          <span class="screen-reader-only">Open menu</span>
          <p>Check the trail conditions first.</p>
        </div>
        <div class="cookieBanner">Choose cookies</div>
      </main>`,
    expected:
      "Hiking plans Overread can read directions. Check the trail conditions first.",
    inlineWord: { selector: "strong", index: 2, text: "Overread" },
  },
  {
    name: "keeps the full story across nested sections and excludes nested cards",
    html: `
      <main>
        <header><h1>A guide to kettles</h1></header>
        <article>
          <p>All you need is water.</p>
          <section><h2>The basics</h2><p>Start with a clean kettle.</p></section>
          <section><h2>Boiling</h2><p>Put the kettle on the stove. Wait until steam comes out of the spout.</p></section>
          <article><h3>More reading</h3><a href="/related">How to brew tea</a></article>
        </article>
      </main>`,
    expected:
      "A guide to kettles All you need is water. The basics Start with a clean kettle. Boiling Put the kettle on the stove. Wait until steam comes out of the spout.",
  },
  {
    name: "does not narrate a menu when there is no story",
    html: `
      <header><h1>News</h1><nav>Home About</nav></header>
      <main>
        <h2><a href="/local">Local</a></h2><h2><a href="/weather">Weather</a></h2>
        <a href="/signup">Sign up</a><button>Subscribe</button>
      </main>`,
    expected: "",
  },
];

test("article extraction", async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
  });
  t.after(() => browser.close());

  for (const { name, html, selection, expected, inlineWord } of fixtures) {
    await t.test(name, async (t) => {
      const page = await browser.newPage({ offline: true });
      t.after(() => page.close());
      await page.route(url, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<!doctype html>${html}`,
        }),
      );
      await page.goto(url);
      await page.evaluate(() => {
        globalThis.startMessages = [];
        globalThis.controls = [];
        globalThis.chrome.runtime = {
          async sendMessage(message) {
            if (message.action === "start")
              globalThis.startMessages.push(message);
            if (message.action === "control") globalThis.controls.push(message);
            return { ok: true };
          },
          onMessage: {
            addListener(fn) {
              globalThis.receive = fn;
            },
          },
        };
      });
      for (const path of scripts) await page.addScriptTag({ path });

      const messages = await page.evaluate(async (fragment) => {
        if (fragment) {
          const node = document.querySelector("#selection").firstChild;
          const start = node.data.indexOf(fragment);
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, start + fragment.length);
          getSelection().addRange(range);
        }
        await globalThis.startOverread();
        return globalThis.startMessages;
      }, selection);

      if (!expected) {
        assert.equal(messages.length, 0);
        return;
      }
      assert.equal(messages.length, 1, "sends one start message");
      const [{ parts, stats }] = messages;
      assert.deepEqual(
        { text: parts.join(" "), words: stats.words, scope: stats.scope },
        {
          text: expected,
          words: expected.split(" ").length,
          scope: selection ? "selection" : "full article",
        },
      );
      if (inlineWord) {
        const highlight = await page.evaluate((word) => {
          receive({
            action: "state",
            client: startMessages[0].client,
            state: { follow: true, playing: false, index: 0, word },
          });
          return CSS.highlights
            .get("overread-word")
            .values()
            .next()
            .value.toString();
        }, inlineWord.index);
        assert.equal(highlight, inlineWord.text);
        await page.locator(inlineWord.selector).dblclick();
        const seek = await page.evaluate(() => controls.at(-1));
        assert.equal(seek.command, "word");
        assert.deepEqual(seek.value, { index: 0, word: inlineWord.index });
      }
    });
  }
});
