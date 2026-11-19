const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { JSDOM } = require('jsdom');

// Set up browser globals via JSDOM so DOMParser and Defuddle/Turndown work in Node
const baseDom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'https://example.com/',
});
global.window = baseDom.window;
global.document = baseDom.window.document;
global.DOMParser = baseDom.window.DOMParser;
global.Node = baseDom.window.Node;
global.HTMLElement = baseDom.window.HTMLElement;

// Stub the external 'obsidian' module for running outside Obsidian
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') {
    return {
      Plugin: class Plugin {},
      PluginSettingTab: class PluginSettingTab {},
      Setting: class Setting {},
      Notice: class Notice {},
      TFile: class TFile {},
      normalizePath: (p) => p.replace(/\\/g, '/'),
      requestUrl: async () => ({ status: 200, text: '' }),
      moment: () => ({
        format: (fmt) => (fmt === 'YYYY-MM-DD HH:mm' ? '2026-11-19 23:59' : '2026-11-19'),
      }),
    };
  }
  return originalLoad.apply(this, arguments);
};

const DailyLinkClipperPlugin = require('../main.js');

function runTest() {
  const plugin = new DailyLinkClipperPlugin();

  const fixtures = [
    {
      name: 'systems-article.html',
      file: path.join(__dirname, 'fixtures', 'systems-article.html'),
      url: 'https://systemsweekly.dev/articles/2026/zero-copy-serialization',
      expected: {
        title: 'Zero-Copy Serialization in Modern Storage Engines',
        author: 'Elena Vance',
        published: '2026-04-15',
        site: 'Systems Weekly',
        minLength: 2100,
        resolvedLink: 'https://systemsweekly.dev/guides/page-layout',
        resolvedRelativeLink: 'https://systemsweekly.dev/articles/2026/io-uring-series',
        resolvedImage: 'https://systemsweekly.dev/articles/assets/zero-copy-page.png',
        excludedText: 'Subscribe now for 50% off annual memberships!',
      },
    },
    {
      name: 'local-first-essay.html',
      file: path.join(__dirname, 'fixtures', 'local-first-essay.html'),
      url: 'https://fieldnotes.org/posts/local-first-software',
      expected: {
        title: 'The Quiet Return of Local-First Software',
        author: 'Marcus Lindqvist',
        published: '2026-09-02',
        site: 'Field Notes',
        minLength: 700,
        resolvedLink: 'https://fieldnotes.org/research/sqlite-sync',
        resolvedImage: 'https://fieldnotes.org/posts/diagrams/merge-graph.svg',
        excludedText: 'Footer links: RSS Feed',
      },
    },
  ];

  for (const fixture of fixtures) {
    const html = fs.readFileSync(fixture.file, 'utf8');
    const metadata = plugin.extractMetadata(fixture.url, { status: 200, html });
    const prompt = plugin.composeClassificationPrompt(metadata);
    const noteContent = plugin.buildNoteContent(metadata, 'article', 'Daily/2026-11-19.md');

    console.log('='.repeat(80));
    console.log(`FIXTURE: ${fixture.name} (${fixture.url})`);
    console.log('-'.repeat(80));
    console.log('Extracted Metadata:', {
      url: metadata.url,
      title: metadata.title,
      description: metadata.description,
      author: metadata.author,
      published: metadata.published,
      site: metadata.site,
      contentLength: metadata.text.length,
      excerptLength: (metadata.excerpt || '').length,
    });
    console.log('\nClassification Prompt:\n' + prompt);
    console.log('\nGenerated Note Content:\n' + noteContent);
    console.log('');

    assert.strictEqual(metadata.title, fixture.expected.title, `${fixture.name}: title mismatch`);
    assert.strictEqual(metadata.author, fixture.expected.author, `${fixture.name}: author mismatch`);
    assert.strictEqual(metadata.published, fixture.expected.published, `${fixture.name}: published mismatch`);
    assert.strictEqual(metadata.site, fixture.expected.site, `${fixture.name}: site mismatch`);
    assert.ok(
      metadata.text.length >= fixture.expected.minLength,
      `${fixture.name}: expected content length >= ${fixture.expected.minLength}, got ${metadata.text.length}`,
    );
    assert.ok(
      metadata.text.includes(fixture.expected.resolvedLink),
      `${fixture.name}: expected resolved link ${fixture.expected.resolvedLink}`,
    );
    if (fixture.expected.resolvedRelativeLink) {
      assert.ok(
        metadata.text.includes(fixture.expected.resolvedRelativeLink),
        `${fixture.name}: expected resolved relative link ${fixture.expected.resolvedRelativeLink}`,
      );
    }
    assert.ok(
      metadata.text.includes(fixture.expected.resolvedImage),
      `${fixture.name}: expected resolved image ${fixture.expected.resolvedImage}`,
    );
    assert.ok(
      !metadata.text.includes(fixture.expected.excludedText),
      `${fixture.name}: expected clutter "${fixture.expected.excludedText}" to be removed`,
    );
    assert.ok(
      noteContent.includes(`author: "${fixture.expected.author}"`),
      `${fixture.name}: expected author in frontmatter`,
    );
    assert.ok(
      noteContent.includes(`published: "${fixture.expected.published}"`),
      `${fixture.name}: expected published in frontmatter`,
    );
    assert.ok(
      noteContent.includes(`site: "${fixture.expected.site}"`),
      `${fixture.name}: expected site in frontmatter`,
    );
    assert.ok(
      !prompt.includes('](') && !prompt.includes('**'),
      `${fixture.name}: expected plain-text excerpt in classification prompt`,
    );
  }

  // Verify fallback path when Defuddle yields < 200 chars
  const shortHtml = `<!DOCTYPE html><html><head><title>Short Page</title><meta name="description" content="Brief desc"></head><body><nav>Menu</nav>\n<p>Too short for full article extraction.</p></body></html>`;
  const fallbackMeta = plugin.extractMetadata('https://example.com/short', { status: 200, html: shortHtml });
  console.log('='.repeat(80));
  console.log('FALLBACK CHECK (< 200 chars):');
  console.log({
    title: fallbackMeta.title,
    description: fallbackMeta.description,
    text: fallbackMeta.text,
  });
  assert.strictEqual(fallbackMeta.title, 'Short Page');
  assert.strictEqual(fallbackMeta.description, 'Brief desc');
  assert.strictEqual(fallbackMeta.text, 'Menu Too short for full article extraction.');
  console.log('All assertions passed.');
}

runTest();
