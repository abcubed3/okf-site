#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(SITE_ROOT, 'public');
const DOCS_OUT_DIR = path.join(PUBLIC_DIR, 'docs');
const CONTENT_DIR = path.join(SITE_ROOT, 'content');
const GUIDES_SRC_DIR = path.join(CONTENT_DIR, 'guides');
const SIBLING_OKF_DOCS = process.env.OKF_DOCS_DIR || path.resolve(SITE_ROOT, '..', 'okf', 'docs');
const SITE_ORIGIN = 'https://okfgo.dev';
const LLMS_FULL_MAX_BYTES = 150 * 1024;

const GUIDES_META = [
  {
    file: 'harvesting.md',
    slug: 'harvesting',
    title: 'Harvesting Data Guide',
    summary: 'Extract metadata from Postgres, MySQL, BigQuery, Spanner, OpenAPI, Protobuf, Git, and web docs.'
  },
  {
    file: 'assembly.md',
    slug: 'assembly',
    title: 'Context Assembly Guide',
    summary: 'Assemble deterministic BFS context and configure token-budget controls for AI agents.'
  },
  {
    file: 'mcp.md',
    slug: 'mcp',
    title: 'Model Context Protocol (MCP) Guide',
    summary: 'Serve your OKF bundle to MCP clients over Standard I/O or Streamable HTTP.'
  },
  {
    file: 'inspect.md',
    slug: 'inspect',
    title: 'Inspecting Bundles Guide',
    summary: 'CLI reference for okf inspect summary metrics, trust tiers, and metadata filtering.'
  },
  {
    file: 'authentication.md',
    slug: 'authentication',
    title: 'Authentication Guide',
    summary: 'Authenticate with Google Cloud services like BigQuery and Cloud Spanner.'
  },
  {
    file: 'MARKETPLACE_PUBLISHING.md',
    slug: 'marketplace-publishing',
    title: 'Marketplace Publishing Guide',
    summary: 'Publish okf lint to GitHub Marketplace and GitLab CI/CD Catalog.'
  },
  {
    file: 'mcp-apps-plan.md',
    slug: 'mcp-apps-plan',
    title: 'MCP Apps Interactive UI Plan',
    summary: 'Architecture and implementation plan for interactive UI extensions alongside OKF MCP tools.',
    optional: true
  }
];

const GROUP_ORDER = [
  'Core Workflow',
  'Authoring & Validation',
  'AI & Serving',
  'Bundle Operations',
  'OKF Hub'
];

const HOMEPAGE_SECTIONS = [
  {
    id: 'section-quickstart',
    title: 'Quickstart — Adopt in 3 commands',
    summary: 'Harvest or author, validate links and trust, and connect OKF to AI agents in 60 seconds.',
    url: '/#quickstart',
    headings: ['Harvest or author', 'Validate links & trust', 'Give it to AI agents']
  },
  {
    id: 'section-how-it-works',
    title: 'How OKF Works — Plain Markdown & BFS Graph',
    summary: 'Git-native Markdown concepts connected by standard links with deterministic BFS context assembly.',
    url: '/#how-it-works',
    headings: ['Auto-Harvest Sources', 'Trust & Governance (v0.3)', 'MCP & Agent Skills', 'Fast Go Tooling']
  },
  {
    id: 'section-cli',
    title: 'CLI Preview — Interactive Terminal',
    summary: 'Preview okf harvest, okf lint, okf skill, okf mcp, and okf ask in the browser.',
    url: '/#cli',
    headings: ['Explore the CLI']
  },
  {
    id: 'section-integrations',
    title: 'Integrations — MCP, Skills, CI & Docker',
    summary: 'Copy-paste configuration for mcp.json, Agent Skills, GitHub Actions CI, and Docker HTTP MCP.',
    url: '/#integrations',
    headings: ['MCP Client (mcp.json)', 'Agent Skills', 'GitHub Actions CI', 'Docker (HTTP MCP)']
  },
  {
    id: 'section-playground',
    title: 'Interactive Concept Parser Playground',
    summary: 'Edit YAML frontmatter and Markdown live to test OKF v0.3 validation, trust tiers, and links.',
    url: '/#playground',
    headings: ['Markdown Editor (OKF v0.3)', 'Parsed Concept Summary']
  }
];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function syncGuidesFromSiblingRepo() {
  if (!fs.existsSync(SIBLING_OKF_DOCS)) return;
  fs.mkdirSync(GUIDES_SRC_DIR, { recursive: true });
  for (const guide of GUIDES_META) {
    const src = path.join(SIBLING_OKF_DOCS, guide.file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(GUIDES_SRC_DIR, guide.file));
    }
  }
}

function rewriteMarkdownHref(href) {
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('#') || trimmed.startsWith('/')) {
    return trimmed;
  }
  const [filePart, hashPart] = trimmed.split('#');
  const base = path.basename(filePart);
  const match = GUIDES_META.find((g) => g.file.toLowerCase() === base.toLowerCase());
  if (match) {
    return `/docs/guides/${match.slug}/${hashPart ? '#' + hashPart : ''}`;
  }
  if (base.toLowerCase() === 'readme.md') {
    return '/docs/';
  }
  return `https://github.com/abcubed3/okf/blob/main/docs/${trimmed}`;
}

function renderInlineMarkdown(text) {
  const codeSpans = [];
  let out = text.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  out = escapeHtml(out);

  // Links [label](href)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const resolved = rewriteMarkdownHref(href);
    const external = /^https?:\/\//i.test(resolved)
      ? ' target="_blank" rel="noopener noreferrer"'
      : '';
    return `<a href="${escapeHtml(resolved)}"${external}>${label}</a>`;
  });

  // Bold and italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Restore inline code
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
  return out;
}

function renderCodeBlock(code, lang, idPrefix, counter) {
  const id = `${idPrefix}-code-${counter.n++}`;
  const langAttr = lang ? ` class="language-${escapeHtml(lang)}"` : '';
  return `<div class="code-block-container docs-code-block">
  <pre><code id="${id}"${langAttr}>${escapeHtml(code)}</code></pre>
  <button class="btn-copy" type="button" data-copy-target="${id}" aria-label="Copy code snippet">
    <svg class="copy-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
    <span class="copy-text">Copy</span>
  </button>
</div>`;
}

function parseMarkdown(md, idPrefix = 'doc') {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const toc = [];
  const usedIds = new Set();
  const counter = { n: 1 };
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      html.push(renderCodeBlock(codeLines.join('\n'), lang, idPrefix, counter));
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawText = headingMatch[2].trim();
      const plainText = rawText
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1$2')
        .trim();
      const baseId = slugify(plainText);
      let id = baseId;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${baseId}-${suffix}`)) {
          suffix++;
        }
        id = `${baseId}-${suffix}`;
      }
      usedIds.add(id);
      if (level >= 2 && level <= 3) {
        toc.push({ level, id, text: plainText });
      }
      html.push(`<h${level} id="${escapeHtml(id)}">${renderInlineMarkdown(rawText)}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      html.push('<hr>');
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      html.push(`<blockquote><p>${renderInlineMarkdown(quoteLines.join(' '))}</p></blockquote>`);
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const splitRow = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = splitRow(line);
      i += 2; // skip header & divider
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      html.push(`<div class="flag-table-wrapper"><table class="flag-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim());
        i++;
      }
      html.push(`<ul>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim());
        i++;
      }
      html.push(`<ol>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    html.push(`<p>${renderInlineMarkdown(paraLines.join(' '))}</p>`);
  }

  return { html: html.join('\n'), headings: toc.map((h) => h.text), toc };
}

function escapeMdTableCell(str) {
  return String(str || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function serializeCommandMarkdown(cmd) {
  const lines = [];
  lines.push(`# okf ${cmd.name}`);
  lines.push('');
  if (cmd.summary) {
    lines.push(`> ${cmd.summary}`);
    lines.push('');
  }
  if (cmd.description) {
    lines.push(cmd.description);
    lines.push('');
  }
  if (cmd.aliases && cmd.aliases.length) {
    lines.push(`**Aliases:** ${cmd.aliases.map((a) => `\`okf ${a}\``).join(', ')}`);
    lines.push('');
  }

  lines.push('## Usage');
  lines.push('');
  lines.push('```bash');
  lines.push(cmd.usage);
  lines.push('```');
  lines.push('');

  if (cmd.subcommands && cmd.subcommands.length) {
    lines.push('## Subcommands');
    lines.push('');
    lines.push('| Subcommand | Description |');
    lines.push('| --- | --- |');
    for (const sc of cmd.subcommands) {
      lines.push(`| \`okf ${escapeMdTableCell(cmd.name)} ${escapeMdTableCell(sc.name)}\` | ${escapeMdTableCell(sc.description)} |`);
    }
    lines.push('');
  }

  lines.push('## Flags');
  lines.push('');
  if (cmd.flags && cmd.flags.length) {
    lines.push('| Flag | Shorthand | Default | Description |');
    lines.push('| --- | --- | --- | --- |');
    for (const f of cmd.flags) {
      const flagName = `\`${escapeMdTableCell(f.name)}\``;
      const shorthand = f.shorthand ? `\`${escapeMdTableCell(f.shorthand)}\`` : '—';
      const defVal = f.default !== '' ? `\`${escapeMdTableCell(f.default)}\`` : '—';
      lines.push(`| ${flagName} | ${shorthand} | ${defVal} | ${escapeMdTableCell(f.description)} |`);
    }
  } else {
    lines.push('This command takes no command-specific flags. Pass `--help` for usage details.');
  }
  lines.push('');

  if (cmd.examples && cmd.examples.length) {
    lines.push('## Examples');
    lines.push('');
    for (const ex of cmd.examples) {
      lines.push(`### ${ex.label}`);
      lines.push('');
      lines.push('```bash');
      lines.push(ex.command);
      lines.push('```');
      lines.push('');
    }
  }

  return lines.join('\n');
}

function renderSharedHeader({ activeNav = 'docs' } = {}) {
  const navClass = (name) => (activeNav === name ? 'nav-link active' : 'nav-link');
  return `    <header class="site-header">
        <div class="header-container">
            <a href="/" class="logo-group" aria-label="OKF-go Home">
                <img src="/favicon.svg" alt="OKF-go Logo" class="header-logo-icon" width="32" height="32">
                <span class="logo-text">OKFgo</span>
            </a>

            <nav class="site-nav" aria-label="Main Navigation">
                <a href="/#quickstart" class="${navClass('quickstart')}">Quickstart</a>
                <a href="/#how-it-works" class="${navClass('how-it-works')}">How It Works</a>
                <a href="/docs/cli/" class="${navClass('cli')}">CLI</a>
                <a href="/docs/" class="${navClass('docs')}">Docs</a>
                <a href="/#integrations" class="${navClass('integrations')}">Integrations</a>
                <a href="/#playground" class="${navClass('playground')}">Playground</a>
            </nav>

            <div class="header-actions">
                <button class="search-trigger-btn" id="open-search-btn" type="button" aria-label="Search documentation and CLI commands (Cmd+K)">
                    <svg class="search-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <span class="search-trigger-label">Search...</span>
                    <kbd class="search-kbd" data-search-kbd>⌘K</kbd>
                </button>
                <button class="icon-action-btn mobile-search-btn" id="mobile-search-btn" type="button" aria-label="Open search">
                    <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                </button>
                <button class="theme-toggle-btn" id="theme-toggle" type="button" aria-label="Toggle light or dark theme" title="Toggle light or dark theme">
                    <svg class="sun-icon" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <circle cx="12" cy="12" r="5"></circle>
                        <line x1="12" y1="1" x2="12" y2="3"></line>
                        <line x1="12" y1="21" x2="12" y2="23"></line>
                        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                        <line x1="1" y1="12" x2="3" y2="12"></line>
                        <line x1="21" y1="12" x2="23" y2="12"></line>
                        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
                    </svg>
                    <svg class="moon-icon" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
                    </svg>
                </button>
                <a href="https://github.com/abcubed3/okf" target="_blank" rel="noopener noreferrer" class="btn btn-secondary github-btn" id="github-link">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.9.01.64.01 1.11.01 1.25 0 .21-.15.47-.55.38A8.014 8.014 0 0 1 0 8c0-4.42 3.58-8 8-8z"></path></svg>
                    <span>GitHub</span>
                </a>
                <a href="/#quickstart" class="btn btn-primary header-cta" id="header-cta-install">Get Started</a>
                <button class="icon-action-btn mobile-menu-btn" id="mobile-menu-btn" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="mobile-drawer">
                    <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <line x1="3" y1="6" x2="21" y2="6"></line>
                        <line x1="3" y1="12" x2="21" y2="12"></line>
                        <line x1="3" y1="18" x2="21" y2="18"></line>
                    </svg>
                </button>
            </div>
        </div>
    </header>`;
}

function renderSharedOverlays() {
  return `    <!-- Command-Palette Search Modal -->
    <dialog class="search-modal-dialog" id="search-modal" aria-label="Search OKFgo documentation">
        <div class="search-modal">
            <div class="search-input-row">
                <svg class="search-modal-icon" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
                <input type="text" class="search-input" id="search-modal-input" role="combobox" aria-autocomplete="list" aria-controls="search-results" aria-expanded="true" placeholder="Search commands, flags, docs, and guides..." autocomplete="off" spellcheck="false" aria-label="Search commands, flags, docs, and guides">
                <button type="button" class="search-clear-btn" id="search-clear-btn" aria-label="Clear search query" hidden>
                    <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
                <button type="button" class="search-esc-btn" id="search-esc-btn"><span>Close</span><kbd aria-hidden="true">Esc</kbd></button>
            </div>
            <div class="search-results" id="search-results" role="listbox" aria-label="Search results"></div>
            <div class="search-empty" id="search-empty" hidden></div>
            <div class="search-modal-footer">
                <div class="search-footer-hints">
                    <span><kbd>↑↓</kbd> Navigate</span>
                    <span><kbd>↵</kbd> Open</span>
                    <span><kbd>Esc</kbd> Close</span>
                </div>
                <span class="search-result-count" id="search-result-count" aria-live="polite" aria-atomic="true"></span>
            </div>
        </div>
    </dialog>

    <!-- Mobile Navigation Drawer -->
    <dialog class="mobile-drawer-dialog" id="mobile-drawer" aria-label="Mobile Navigation">
        <div class="mobile-drawer-panel">
            <div class="mobile-drawer-header">
                <a href="/" class="logo-group">
                    <img src="/favicon.svg" alt="OKF-go Logo" class="header-logo-icon" width="28" height="28">
                    <span class="logo-text">OKFgo</span>
                </a>
                <button class="icon-action-btn" id="mobile-drawer-close" type="button" aria-label="Close navigation menu">
                    <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
            <nav class="mobile-drawer-nav" aria-label="Mobile Primary Navigation">
                <a href="/#quickstart" class="mobile-nav-link">Quickstart</a>
                <a href="/#how-it-works" class="mobile-nav-link">How It Works</a>
                <a href="/docs/cli/" class="mobile-nav-link">CLI Reference</a>
                <a href="/docs/" class="mobile-nav-link">Docs</a>
                <a href="/#integrations" class="mobile-nav-link">Integrations</a>
                <a href="/#playground" class="mobile-nav-link">Playground</a>
            </nav>
            <div class="mobile-drawer-actions">
                <a href="https://github.com/abcubed3/okf" target="_blank" rel="noopener noreferrer" class="btn btn-secondary mobile-drawer-btn">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.9.01.64.01 1.11.01 1.25 0 .21-.15.47-.55.38A8.014 8.014 0 0 1 0 8c0-4.42 3.58-8 8-8z"></path></svg>
                    <span>GitHub</span>
                </a>
                <a href="/#quickstart" class="btn btn-primary mobile-drawer-btn">Get Started</a>
            </div>
        </div>
    </dialog>`;
}

function renderSharedFooter() {
  return `    <footer class="site-footer">
        <div class="footer-container">
            <div class="footer-brand">
                <img src="/favicon.svg" alt="OKF-go Logo" class="footer-logo-icon" width="26" height="26">
                <span class="footer-logo-text">OKFgo</span>
                <span class="footer-copy">&copy; 2026 &bull; Apache 2.0 License</span>
            </div>
            <div class="footer-links">
                <a href="https://github.com/abcubed3/okf" target="_blank" rel="noopener noreferrer">GitHub</a>
                <a href="https://github.com/abcubed3/okf/releases" target="_blank" rel="noopener noreferrer">Releases</a>
                <a href="/docs/">Docs</a>
                <a href="/docs/cli/">CLI Reference</a>
                <a href="https://github.com/open-knowledge-format/open-knowledge-format" target="_blank" rel="noopener noreferrer">OKF Spec v0.3</a>
            </div>
        </div>
    </footer>`;
}

function renderSidebar(commands, activePath) {
  const linkClass = (href) => (href === activePath ? 'docs-sidebar-link active' : 'docs-sidebar-link');

  const cliLinks = commands
    .map((cmd) => {
      const href = `/docs/cli/${cmd.name}/`;
      return `<li><a href="${href}" class="${linkClass(href)}"><code>okf ${escapeHtml(cmd.name)}</code></a></li>`;
    })
    .join('\n');

  const guideLinks = GUIDES_META.map((guide) => {
    const href = `/docs/guides/${guide.slug}/`;
    return `<li><a href="${href}" class="${linkClass(href)}">${escapeHtml(guide.title.replace(/ Guide$/, ''))}</a></li>`;
  }).join('\n');

  return `<aside class="docs-sidebar" aria-label="Documentation Navigation">
    <div class="docs-sidebar-section">
        <div class="docs-sidebar-heading">Getting Started</div>
        <ul class="docs-sidebar-list">
            <li><a href="/docs/" class="${linkClass('/docs/')}">Overview</a></li>
            <li><a href="/docs/cli/" class="${linkClass('/docs/cli/')}">CLI Reference (${commands.length})</a></li>
        </ul>
    </div>
    <div class="docs-sidebar-section">
        <div class="docs-sidebar-heading">Guides</div>
        <ul class="docs-sidebar-list">
            ${guideLinks}
        </ul>
    </div>
    <div class="docs-sidebar-section">
        <div class="docs-sidebar-heading">CLI Commands</div>
        <ul class="docs-sidebar-list docs-sidebar-cli-list">
            ${cliLinks}
        </ul>
    </div>
</aside>`;
}

function renderTocList(toc) {
  return `<ul class="docs-toc-list">
${toc
  .map(
    (item, idx) =>
      `        <li class="docs-toc-item docs-toc-level-${item.level}"><a href="#${escapeHtml(item.id)}" class="docs-toc-link${idx === 0 ? ' active' : ''}" data-toc-target="${escapeHtml(item.id)}"${idx === 0 ? ' aria-current="location"' : ''}>${escapeHtml(item.text)}</a></li>`
  )
  .join('\n')}
    </ul>`;
}

function renderEditOnGitHubLink(editUrl, className = 'docs-edit-link') {
  if (!editUrl) return '';
  return `<a href="${escapeHtml(editUrl)}" target="_blank" rel="noopener noreferrer" class="${className}">
    <svg class="docs-edit-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
    </svg>
    <span>Edit this page on GitHub</span>
</a>`;
}

function renderDesktopToc(toc, editUrl) {
  if (!toc || !toc.length) return '';
  return `<aside class="docs-toc" aria-label="On this page">
    <div class="docs-toc-inner">
        <div class="docs-toc-heading" id="docs-toc-title">On this page</div>
        <nav aria-labelledby="docs-toc-title">
            ${renderTocList(toc)}
        </nav>
        ${editUrl ? `<hr class="docs-toc-divider">\n        ${renderEditOnGitHubLink(editUrl, 'docs-toc-edit-link')}` : ''}
    </div>
</aside>`;
}

function renderMobileToc(toc) {
  if (!toc || !toc.length) return '';
  return `<details class="docs-toc-mobile">
    <summary class="docs-toc-mobile-summary">
        <span>On this page</span>
        <svg class="docs-toc-chevron" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
            <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
    </summary>
    <nav class="docs-toc-mobile-nav" aria-label="On this page">
        ${renderTocList(toc)}
    </nav>
</details>`;
}

function renderPageHeaderBar(breadcrumbHtml, markdownUrl) {
  return `<div class="docs-page-header-bar">
    ${breadcrumbHtml}
    ${
      markdownUrl
        ? `<button class="btn-copy-markdown" type="button" data-markdown-url="${escapeHtml(markdownUrl)}" aria-label="Copy page as Markdown">
        <svg class="copy-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
        <span class="copy-md-text">Copy as Markdown</span>
    </button>`
        : ''
    }
</div>`;
}

function renderDocsPageFooter({ prev, next, editUrl }) {
  const prevCard = prev
    ? `<a href="${escapeHtml(prev.href)}" class="docs-pagination-card docs-pagination-prev" rel="prev">
        <span class="docs-pagination-label">Previous</span>
        <span class="docs-pagination-title">&larr; ${escapeHtml(prev.title)}</span>
    </a>`
    : '<div class="docs-pagination-spacer" aria-hidden="true"></div>';

  const nextCard = next
    ? `<a href="${escapeHtml(next.href)}" class="docs-pagination-card docs-pagination-next" rel="next">
        <span class="docs-pagination-label">Next</span>
        <span class="docs-pagination-title">${escapeHtml(next.title)} &rarr;</span>
    </a>`
    : '<div class="docs-pagination-spacer" aria-hidden="true"></div>';

  return `<footer class="docs-page-footer">
    <nav class="docs-pagination" aria-label="Documentation pagination">
        ${prevCard}
        ${nextCard}
    </nav>
    ${editUrl ? `<div class="docs-page-footer-meta">${renderEditOnGitHubLink(editUrl)}</div>` : ''}
</footer>`;
}

function renderPage({ title, description, activeNav, activePath, markdownPath, commands, mainHtml, toc = [], editUrl = '' }) {
  const hasToc = Array.isArray(toc) && toc.length > 0;
  const layoutClass = hasToc ? 'docs-layout docs-layout--with-toc' : 'docs-layout';
  const canonicalUrl = `${SITE_ORIGIN}${activePath}`;
  const markdownUrl = markdownPath ? `${SITE_ORIGIN}${markdownPath}` : '';
  const alternateLink = markdownUrl
    ? `\n    <link rel="alternate" type="text/markdown" title="${escapeHtml(title)} (Markdown)" href="${escapeHtml(markdownUrl)}">`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)} | OKFgo Docs</title>
    <meta name="description" content="${escapeHtml(description)}">
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}">${alternateLink}

    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">

    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
    <link rel="shortcut icon" href="/favicon.ico">

    <link rel="stylesheet" href="/style.css">

    <script>
        (function () {
            const savedTheme = localStorage.getItem('theme');
            if (savedTheme === 'light' || (!savedTheme && window.matchMedia('(prefers-color-scheme: light)').matches)) {
                document.documentElement.setAttribute('data-theme', 'light');
            } else {
                document.documentElement.setAttribute('data-theme', 'dark');
            }
        })();
    </script>
</head>
<body>
${renderSharedHeader({ activeNav })}

    <main class="docs-main">
        <div class="${layoutClass}">
            ${renderSidebar(commands, activePath)}
            <article class="docs-content">
                ${mainHtml}
            </article>
            ${hasToc ? renderDesktopToc(toc, editUrl) : ''}
        </div>
    </main>

${renderSharedFooter()}
${renderSharedOverlays()}

    <script type="module" src="/app.js"></script>
</body>
</html>
`;
}

function writeFileEnsureDir(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, 'utf8');
}

function escapeMarkdownTableCell(str) {
  return String(str).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function rewriteMarkdownHrefForMirror(href) {
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('#') || trimmed.startsWith('/')) {
    return trimmed;
  }
  const [filePart, hashPart] = trimmed.split('#');
  const base = path.basename(filePart);
  const match = GUIDES_META.find((g) => g.file.toLowerCase() === base.toLowerCase());
  if (match) {
    return `${SITE_ORIGIN}/docs/guides/${match.slug}.md${hashPart ? '#' + hashPart : ''}`;
  }
  if (base.toLowerCase() === 'readme.md') {
    return `${SITE_ORIGIN}/docs/index.md`;
  }
  return `https://github.com/abcubed3/okf/blob/main/docs/${trimmed}`;
}

function renderGuideMarkdown(rawMd) {
  const lines = rawMd.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  const rewritten = lines.map((line) => {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    return line.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (full, label, href) => {
      return `[${label}](${rewriteMarkdownHrefForMirror(href)})`;
    });
  });
  return `${rewritten.join('\n').trim()}\n`;
}

function renderHomepageMarkdown(commands) {
  const publicGuides = GUIDES_META.filter((g) => !g.optional);
  const sectionBullets = HOMEPAGE_SECTIONS.map(
    (s) => `- **${s.title}**: ${s.summary}`
  ).join('\n');
  const guideBullets = publicGuides
    .map((g) => `- [${g.title}](${SITE_ORIGIN}/docs/guides/${g.slug}.md): ${g.summary}`)
    .join('\n');

  return `# OKF-go

> Turn databases, APIs, and docs into verified Markdown knowledge graphs for AI agents via MCP and Agent Skills. Fast, single-binary Go CLI for the Open Knowledge Format (OKF v0.3).

- Website: ${SITE_ORIGIN}/
- LLM Index: ${SITE_ORIGIN}/llms.txt
- Full Documentation: ${SITE_ORIGIN}/llms-full.txt
- Documentation Hub: ${SITE_ORIGIN}/docs/index.md
- CLI Command Reference (${commands.length} commands): ${SITE_ORIGIN}/docs/cli/index.md
- GitHub: https://github.com/abcubed3/okf

## Quickstart Installation

\`\`\`bash
curl -sSfL https://okfgo.dev/install.sh | sh
\`\`\`

Alternative installation via Go (requires Go 1.27+):

\`\`\`bash
go install github.com/abcubed3/okf/cmd/okf@latest
\`\`\`

## Core Workflow

1. **Harvest or author**: Run \`okf init ./knowledge\` or \`okf harvest db|openapi|proto|git|web\` to generate OKF v0.3 Markdown concepts.
2. **Validate links & trust**: Run \`okf lint ./knowledge --strict\` to verify frontmatter schemas, provenance, freshness, and relative links.
3. **Serve AI agents**: Run \`okf mcp --bundle ./knowledge\`, \`okf agent setup\`, \`okf skill export\`, or \`okf assemble <id>\`.

## Site Overview

${sectionBullets}

## User Guides

${guideBullets}
`;
}

function renderDocsHubMarkdown(commands) {
  const guideLinks = GUIDES_META.map(
    (g) => `- [${g.title}](${SITE_ORIGIN}/docs/guides/${g.slug}.md): ${g.summary}`
  ).join('\n');

  return `# OKFgo Documentation

> Everything you need to harvest schemas, validate OKF v0.3 knowledge bundles, assemble deterministic BFS context, and serve AI agents via MCP or Agent Skills.

Canonical URL: ${SITE_ORIGIN}/docs/

## Quick Access

- [CLI Command Reference (All ${commands.length} Subcommands)](${SITE_ORIGIN}/docs/cli/index.md): Complete syntax, structured flag tables, defaults, and copyable examples for every \`okf\` command.
- [\`okf assemble\`](${SITE_ORIGIN}/docs/cli/assemble.md): Assemble bounded BFS context from a seed concept within token and character limits.
- [\`okf harvest\`](${SITE_ORIGIN}/docs/cli/harvest.md): Extract concepts from Postgres, MySQL, BigQuery, Spanner, OpenAPI, Protobuf, Git, or web docs.
- [\`okf mcp\`](${SITE_ORIGIN}/docs/cli/mcp.md): Start the Model Context Protocol server over stdio or HTTP for Claude, Cursor, and Antigravity.

## In-Depth Guides

${guideLinks}
`;
}

function renderCliIndexMarkdown(commands) {
  const sections = GROUP_ORDER.map((group) => {
    const groupCmds = commands.filter((c) => c.group === group);
    if (!groupCmds.length) return '';
    const items = groupCmds
      .map((cmd) => {
        const aliasNote =
          cmd.aliases && cmd.aliases.length
            ? ` (aliases: ${cmd.aliases.map((a) => `\`okf ${a}\``).join(', ')})`
            : '';
        return `- [\`okf ${cmd.name}\`](${SITE_ORIGIN}/docs/cli/${cmd.name}.md)${aliasNote}: ${cmd.summary}`;
      })
      .join('\n');
    return `## ${group}\n\n${items}`;
  })
    .filter(Boolean)
    .join('\n\n');

  return `# OKF CLI Commands (${commands.length})

> Every subcommand shipped in the single-binary \`okf\` Go CLI, grouped by workflow.

Canonical URL: ${SITE_ORIGIN}/docs/cli/

${sections}
`;
}

function renderCliCommandMarkdown(cmd, { headingLevel = 1, includeMetadataLinks = true } = {}) {
  const h = '#'.repeat(headingLevel);
  const subH = '#'.repeat(headingLevel + 1);
  const parts = [];

  parts.push(`${h} \`okf ${cmd.name}\``);

  const metaBits = [`Group: ${cmd.group}`];
  if (cmd.aliases && cmd.aliases.length) {
    metaBits.push(`Aliases: ${cmd.aliases.map((a) => `\`okf ${a}\``).join(', ')}`);
  }
  if (includeMetadataLinks) {
    metaBits.push(`Canonical URL: ${SITE_ORIGIN}/docs/cli/${cmd.name}/`);
  }
  parts.push(metaBits.join(' | '));
  parts.push(cmd.description);

  parts.push(`${subH} Usage\n\n\`\`\`bash\n${cmd.usage}\n\`\`\``);

  if (cmd.subcommands && cmd.subcommands.length) {
    const rows = cmd.subcommands
      .map(
        (sc) =>
          `| \`okf ${escapeMarkdownTableCell(cmd.name)} ${escapeMarkdownTableCell(sc.name)}\` | ${escapeMarkdownTableCell(sc.description)} |`
      )
      .join('\n');
    parts.push(
      `${subH} Subcommands\n\n| Subcommand | Description |\n| --- | --- |\n${rows}`
    );
  }

  if (cmd.flags && cmd.flags.length) {
    const rows = cmd.flags
      .map((f) => {
        const flagName = `\`${escapeMarkdownTableCell(f.name)}\``;
        const shorthand = f.shorthand ? `\`${escapeMarkdownTableCell(f.shorthand)}\`` : '—';
        const defVal = f.default !== '' ? `\`${escapeMarkdownTableCell(f.default)}\`` : '—';
        const desc = escapeMarkdownTableCell(f.description);
        return `| ${flagName} | ${shorthand} | ${defVal} | ${desc} |`;
      })
      .join('\n');
    parts.push(
      `${subH} Flags\n\n| Flag | Shorthand | Default | Description |\n| --- | --- | --- | --- |\n${rows}`
    );
  } else {
    parts.push(
      `${subH} Flags\n\nThis command takes no command-specific flags. Pass \`--help\` for usage details.`
    );
  }

  if (cmd.examples && cmd.examples.length) {
    const examplesMd = cmd.examples
      .map((ex) => `${ex.label}:\n\n\`\`\`bash\n${ex.command}\n\`\`\``)
      .join('\n\n');
    parts.push(`${subH} Examples\n\n${examplesMd}`);
  }

  return `${parts.join('\n\n')}\n`;
}

function renderLlmsTxt(commands, builtGuides) {
  const publicGuides = builtGuides.filter((g) => !g.optional);
  const optionalGuides = builtGuides.filter((g) => g.optional);

  const guideLines = publicGuides
    .map((g) => `- [${g.title}](${SITE_ORIGIN}/docs/guides/${g.slug}.md): ${g.summary}`)
    .join('\n');

  const cliLines = commands
    .map((cmd) => `- [okf ${cmd.name}](${SITE_ORIGIN}/docs/cli/${cmd.name}.md): ${cmd.summary}`)
    .join('\n');

  const optionalSection = optionalGuides.length
    ? `\n## Optional\n\n${optionalGuides
        .map((g) => `- [${g.title}](${SITE_ORIGIN}/docs/guides/${g.slug}.md): ${g.summary}`)
        .join('\n')}\n`
    : '';

  return `# OKF-go

> Turn databases, APIs, and docs into verified Markdown knowledge graphs for AI agents via MCP and Agent Skills. Fast, single-binary Go CLI for the Open Knowledge Format (OKF v0.3).

Quickstart install: \`curl -sSfL https://okfgo.dev/install.sh | sh\`

## Documentation

- [Full Documentation (Single File)](${SITE_ORIGIN}/llms-full.txt): Combined OKF-go overview, CLI command reference, and public user guides in one Markdown file.
- [OKF-go Overview](${SITE_ORIGIN}/index.md): Project overview, quickstart install commands, core workflow, and site sections.
- [Documentation Hub](${SITE_ORIGIN}/docs/index.md): Overview of OKFgo guides and CLI documentation.
- [CLI Command Reference Index](${SITE_ORIGIN}/docs/cli/index.md): All ${commands.length} okf CLI subcommands grouped by workflow.

## Guides

${guideLines}

## CLI Commands

${cliLines}
${optionalSection}`;
}

function renderLlmsFullTxt({ indexMd, commands, builtGuides }) {
  const publicGuides = builtGuides.filter((g) => !g.optional);
  const sections = [
    indexMd.trim(),
    `# CLI Command Reference (${commands.length} Commands)\n\n${commands
      .map((cmd) => renderCliCommandMarkdown(cmd, { headingLevel: 2, includeMetadataLinks: false }).trim())
      .join('\n\n---\n\n')}`,
    `# User Guides\n\n${publicGuides
      .map((g) => `<!-- Source: ${SITE_ORIGIN}/docs/guides/${g.slug}.md -->\n\n${g.markdown.trim()}`)
      .join('\n\n---\n\n')}`
  ];

  return `${sections.join('\n\n---\n\n')}\n`;
}

function renderSitemapXml(canonicalPaths) {
  const urlEntries = canonicalPaths
    .map((urlPath) => `  <url>\n    <loc>${escapeHtml(`${SITE_ORIGIN}${urlPath}`)}</loc>\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlEntries}
</urlset>
`;
}

function buildDocs() {
  syncGuidesFromSiblingRepo();

  const commands = JSON.parse(
    fs.readFileSync(path.join(CONTENT_DIR, 'cli-commands.json'), 'utf8')
  );

  // Clean existing generated docs directory
  fs.rmSync(DOCS_OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(DOCS_OUT_DIR, { recursive: true });

  const searchIndex = [];
  const sitemapPaths = ['/'];
  const builtGuides = [];
  let mdMirrorCount = 0;

  // 0. Build public/index.md (homepage Markdown mirror)
  const indexMd = renderHomepageMarkdown(commands);
  writeFileEnsureDir(path.join(PUBLIC_DIR, 'index.md'), indexMd);

  // 1. Build /docs/ overview hub
  const guideCardsHtml = GUIDES_META.map(
    (g) => `<a href="/docs/guides/${g.slug}/" class="docs-card">
      <div class="docs-card-title">${escapeHtml(g.title)}</div>
      <p class="docs-card-desc">${escapeHtml(g.summary)}</p>
    </a>`
  ).join('\n');

  const docsHubHtml = `
    <nav class="docs-breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span aria-hidden="true">/</span> <span>Docs</span>
    </nav>
    <div class="docs-hero">
      <span class="section-tag">Documentation</span>
      <h1 class="docs-title">OKFgo Documentation</h1>
      <p class="docs-lead">Everything you need to harvest schemas, validate OKF v0.3 knowledge bundles, assemble deterministic BFS context, and serve AI agents via MCP or Agent Skills.</p>
    </div>

    <section class="docs-section">
      <h2>Quick Access</h2>
      <div class="docs-card-grid">
        <a href="/docs/cli/" class="docs-card docs-card-featured">
          <div class="docs-card-badge">All ${commands.length} Subcommands</div>
          <div class="docs-card-title">CLI Command Reference</div>
          <p class="docs-card-desc">Complete syntax, structured flag tables, defaults, and copyable examples for every <code>okf</code> command.</p>
        </a>
        <a href="/docs/cli/assemble/" class="docs-card">
          <div class="docs-card-badge">Popular</div>
          <div class="docs-card-title"><code>okf assemble</code></div>
          <p class="docs-card-desc">Assemble bounded BFS context from a seed concept within token and character limits.</p>
        </a>
        <a href="/docs/cli/harvest/" class="docs-card">
          <div class="docs-card-badge">Popular</div>
          <div class="docs-card-title"><code>okf harvest</code></div>
          <p class="docs-card-desc">Extract concepts from Postgres, MySQL, BigQuery, Spanner, OpenAPI, Protobuf, Git, or web docs.</p>
        </a>
        <a href="/docs/cli/mcp/" class="docs-card">
          <div class="docs-card-badge">Popular</div>
          <div class="docs-card-title"><code>okf mcp</code></div>
          <p class="docs-card-desc">Start the Model Context Protocol server over stdio or HTTP for Claude, Cursor, and Antigravity.</p>
        </a>
      </div>
    </section>

    <section class="docs-section">
      <h2>In-Depth Guides</h2>
      <div class="docs-card-grid">
        ${guideCardsHtml}
      </div>
    </section>
  `;

  writeFileEnsureDir(
    path.join(DOCS_OUT_DIR, 'index.html'),
    renderPage({
      title: 'Documentation Overview',
      description: 'Official OKFgo CLI reference and guides for Open Knowledge Format v0.3.',
      activeNav: 'docs',
      activePath: '/docs/',
      markdownPath: '/docs/index.md',
      commands,
      mainHtml: docsHubHtml
    })
  );
  writeFileEnsureDir(path.join(DOCS_OUT_DIR, 'index.md'), renderDocsHubMarkdown(commands));
  mdMirrorCount++;
  sitemapPaths.push('/docs/');

  searchIndex.push({
    id: 'docs-overview',
    type: 'guide',
    group: 'Guides',
    title: 'OKFgo Documentation Overview',
    summary: 'Documentation hub for the OKF CLI reference and in-depth guides.',
    headings: ['Quick Access', 'CLI Command Reference', 'In-Depth Guides'],
    url: '/docs/',
    badge: 'Docs'
  });

  // 2. Build /docs/cli/ command index grouped by workflow
  const groupedSections = GROUP_ORDER.map((group) => {
    const groupCmds = commands.filter((c) => c.group === group);
    if (!groupCmds.length) return '';
    const cards = groupCmds
      .map(
        (cmd) => `<a href="/docs/cli/${cmd.name}/" class="docs-card cli-index-card">
          <div class="cli-card-header">
            <code class="cli-card-cmd">okf ${escapeHtml(cmd.name)}</code>
            ${cmd.aliases && cmd.aliases.length ? `<span class="docs-inline-badge">alias: ${escapeHtml(cmd.aliases.join(', '))}</span>` : ''}
          </div>
          <p class="docs-card-desc">${escapeHtml(cmd.summary)}</p>
        </a>`
      )
      .join('\n');
    return `<section class="docs-section">
      <h2 id="${slugify(group)}">${escapeHtml(group)}</h2>
      <div class="docs-card-grid">
        ${cards}
      </div>
    </section>`;
  }).join('\n');

  const cliIndexHtml = `
    <nav class="docs-breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span aria-hidden="true">/</span>
      <a href="/docs/">Docs</a> <span aria-hidden="true">/</span>
      <span>CLI Reference</span>
    </nav>
    <div class="docs-hero">
      <span class="section-tag">CLI Reference</span>
      <h1 class="docs-title">OKF CLI Commands (${commands.length})</h1>
      <p class="docs-lead">Every subcommand shipped in the single-binary <code>okf</code> Go CLI, grouped by workflow. Press <kbd class="inline-kbd">⌘K</kbd> anytime to jump directly to any command or flag.</p>
    </div>
    ${groupedSections}
  `;

  writeFileEnsureDir(
    path.join(DOCS_OUT_DIR, 'cli', 'index.html'),
    renderPage({
      title: 'CLI Command Reference',
      description: `Complete reference for all ${commands.length} okf CLI subcommands with flag tables and examples.`,
      activeNav: 'cli',
      activePath: '/docs/cli/',
      markdownPath: '/docs/cli/index.md',
      commands,
      mainHtml: cliIndexHtml
    })
  );
  writeFileEnsureDir(path.join(DOCS_OUT_DIR, 'cli', 'index.md'), renderCliIndexMarkdown(commands));
  mdMirrorCount++;
  sitemapPaths.push('/docs/cli/');

  searchIndex.push({
    id: 'docs-cli-index',
    type: 'guide',
    group: 'Guides',
    title: 'CLI Command Reference Index',
    summary: `All ${commands.length} okf CLI subcommands grouped by workflow.`,
    headings: GROUP_ORDER,
    url: '/docs/cli/',
    badge: 'Docs / CLI'
  });

  // 3. Build /docs/cli/<command>/ pages for all 20 subcommands
  const cliEditUrl = 'https://github.com/abcubed3/okf-site/blob/main/content/cli-commands.json';
  for (let cmdIdx = 0; cmdIdx < commands.length; cmdIdx++) {
    const cmd = commands[cmdIdx];
    const prevCmd = cmdIdx > 0 ? commands[cmdIdx - 1] : null;
    const nextCmd = cmdIdx < commands.length - 1 ? commands[cmdIdx + 1] : null;
    const cmdToc = [
      { level: 2, id: 'usage', text: 'Usage' },
      ...(cmd.subcommands && cmd.subcommands.length ? [{ level: 2, id: 'subcommands', text: 'Subcommands' }] : []),
      { level: 2, id: 'flags', text: 'Flags' },
      { level: 2, id: 'examples', text: 'Examples' }
    ];
    const cmdMarkdownUrl = `/docs/cli/${cmd.name}/index.md`;

    const subcommandsHtml =
      cmd.subcommands && cmd.subcommands.length
        ? `<section class="docs-section">
            <h2 id="subcommands">Subcommands</h2>
            <div class="flag-table-wrapper">
              <table class="flag-table">
                <thead>
                  <tr><th>Subcommand</th><th>Description</th></tr>
                </thead>
                <tbody>
                  ${cmd.subcommands
                    .map(
                      (sc) =>
                        `<tr><td><code>okf ${escapeHtml(cmd.name)} ${escapeHtml(sc.name)}</code></td><td>${escapeHtml(sc.description)}</td></tr>`
                    )
                    .join('\n')}
                </tbody>
              </table>
            </div>
          </section>`
        : '';

    const flagsHtml =
      cmd.flags && cmd.flags.length
        ? `<section class="docs-section">
            <h2 id="flags">Flags</h2>
            <div class="flag-table-wrapper">
              <table class="flag-table">
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>Shorthand</th>
                    <th>Default</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  ${cmd.flags
                    .map(
                      (f) => `<tr>
                        <td><code>${escapeHtml(f.name)}</code></td>
                        <td>${f.shorthand ? `<code>${escapeHtml(f.shorthand)}</code>` : '<span class="text-muted">—</span>'}</td>
                        <td>${f.default !== '' ? `<code>${escapeHtml(f.default)}</code>` : '<span class="text-muted">—</span>'}</td>
                        <td>${escapeHtml(f.description)}</td>
                      </tr>`
                    )
                    .join('\n')}
                </tbody>
              </table>
            </div>
          </section>`
        : `<section class="docs-section">
            <h2 id="flags">Flags</h2>
            <p class="docs-muted-note">This command takes no command-specific flags. Pass <code>--help</code> for usage details.</p>
          </section>`;

    const examplesHtml = (cmd.examples || [])
      .map((ex, idx) => {
        const codeId = `cmd-${cmd.name}-ex-${idx + 1}`;
        return `<div class="docs-example">
          <p class="docs-example-label">${escapeHtml(ex.label)}</p>
          <div class="code-block-container docs-code-block">
            <pre><code id="${codeId}">${escapeHtml(ex.command)}</code></pre>
            <button class="btn-copy" type="button" data-copy-target="${codeId}" aria-label="Copy example command">
              <svg class="copy-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              <span class="copy-text">Copy</span>
            </button>
          </div>
        </div>`;
      })
      .join('\n');

    const cmdBreadcrumbHtml = `<nav class="docs-breadcrumb" aria-label="Breadcrumb">
        <a href="/">Home</a> <span aria-hidden="true">/</span>
        <a href="/docs/">Docs</a> <span aria-hidden="true">/</span>
        <a href="/docs/cli/">CLI</a> <span aria-hidden="true">/</span>
        <span>${escapeHtml(cmd.name)}</span>
      </nav>`;

    const cmdMainHtml = `
      ${renderPageHeaderBar(cmdBreadcrumbHtml, cmdMarkdownUrl)}
      ${renderMobileToc(cmdToc)}

      <div class="docs-hero">
        <div class="docs-hero-meta">
          <span class="section-tag">${escapeHtml(cmd.group)}</span>
          ${cmd.aliases && cmd.aliases.length ? `<span class="docs-inline-badge">Alias: okf ${escapeHtml(cmd.aliases.join(', '))}</span>` : ''}
        </div>
        <h1 class="docs-title"><code>okf ${escapeHtml(cmd.name)}</code></h1>
        <p class="docs-lead">${escapeHtml(cmd.description)}</p>
      </div>

      <section class="docs-section">
        <h2 id="usage">Usage</h2>
        <div class="code-block-container docs-code-block">
          <pre><code id="cmd-${cmd.name}-usage">${escapeHtml(cmd.usage)}</code></pre>
          <button class="btn-copy" type="button" data-copy-target="cmd-${cmd.name}-usage" aria-label="Copy usage syntax">
            <svg class="copy-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            <span class="copy-text">Copy</span>
          </button>
        </div>
      </section>

      ${subcommandsHtml}
      ${flagsHtml}

      <section class="docs-section">
        <h2 id="examples">Examples</h2>
        ${examplesHtml}
      </section>

      ${renderDocsPageFooter({
        prev: prevCmd ? { href: `/docs/cli/${prevCmd.name}/`, title: `okf ${prevCmd.name}` } : null,
        next: nextCmd ? { href: `/docs/cli/${nextCmd.name}/`, title: `okf ${nextCmd.name}` } : null,
        editUrl: cliEditUrl
      })}
    `;

    writeFileEnsureDir(
      path.join(DOCS_OUT_DIR, 'cli', cmd.name, 'index.html'),
      renderPage({
        title: `okf ${cmd.name}`,
        description: cmd.summary,
        activeNav: 'cli',
        activePath: `/docs/cli/${cmd.name}/`,
        markdownPath: `/docs/cli/${cmd.name}.md`,
        commands,
        mainHtml: cmdMainHtml,
        toc: cmdToc,
        editUrl: cliEditUrl
      })
    );
    writeFileEnsureDir(
      path.join(DOCS_OUT_DIR, 'cli', `${cmd.name}.md`),
      renderCliCommandMarkdown(cmd)
    );
    mdMirrorCount++;
    sitemapPaths.push(`/docs/cli/${cmd.name}/`);

    writeFileEnsureDir(
      path.join(DOCS_OUT_DIR, 'cli', cmd.name, 'index.md'),
      serializeCommandMarkdown(cmd)
    );

    searchIndex.push({
      id: `cli-${cmd.name}`,
      type: 'cli',
      group: 'CLI Commands',
      command: cmd.name,
      aliases: cmd.aliases || [],
      title: cmd.usage,
      summary: cmd.summary,
      flags: (cmd.flags || []).map((f) => (f.shorthand ? `${f.name} ${f.shorthand}` : f.name)),
      headings: ['Usage', ...(cmd.subcommands?.length ? ['Subcommands'] : []), 'Flags', 'Examples'],
      url: `/docs/cli/${cmd.name}/`,
      badge: 'Docs / CLI'
    });
  }

  // 4. Build /docs/guides/<slug>/ pages from synced Markdown guides
  for (let guideIdx = 0; guideIdx < GUIDES_META.length; guideIdx++) {
    const guide = GUIDES_META[guideIdx];
    const prevGuide = guideIdx > 0 ? GUIDES_META[guideIdx - 1] : null;
    const nextGuide = guideIdx < GUIDES_META.length - 1 ? GUIDES_META[guideIdx + 1] : null;
    const mdPath = path.join(GUIDES_SRC_DIR, guide.file);
    if (!fs.existsSync(mdPath)) {
      console.warn(`Warning: Guide source missing: ${mdPath}`);
      continue;
    }
    const rawMd = fs.readFileSync(mdPath, 'utf8');
    const { html, headings, toc } = parseMarkdown(rawMd, `guide-${guide.slug}`);
    const guideEditUrl = `https://github.com/abcubed3/okf/blob/main/docs/${guide.file}`;
    const guideMarkdownUrl = `/docs/guides/${guide.slug}/index.md`;

    const guideBreadcrumbHtml = `<nav class="docs-breadcrumb" aria-label="Breadcrumb">
        <a href="/">Home</a> <span aria-hidden="true">/</span>
        <a href="/docs/">Docs</a> <span aria-hidden="true">/</span>
        <span>${escapeHtml(guide.title)}</span>
      </nav>`;

    const guideMainHtml = `
      ${renderPageHeaderBar(guideBreadcrumbHtml, guideMarkdownUrl)}
      ${renderMobileToc(toc)}
      <div class="docs-prose">
        ${html}
      </div>
      ${renderDocsPageFooter({
        prev: prevGuide
          ? { href: `/docs/guides/${prevGuide.slug}/`, title: prevGuide.title.replace(/ Guide$/, '') }
          : null,
        next: nextGuide
          ? { href: `/docs/guides/${nextGuide.slug}/`, title: nextGuide.title.replace(/ Guide$/, '') }
          : null,
        editUrl: guideEditUrl
      })}
    `;

    writeFileEnsureDir(
      path.join(DOCS_OUT_DIR, 'guides', guide.slug, 'index.html'),
      renderPage({
        title: guide.title,
        description: guide.summary,
        activeNav: 'docs',
        activePath: `/docs/guides/${guide.slug}/`,
        markdownPath: `/docs/guides/${guide.slug}.md`,
        commands,
        mainHtml: guideMainHtml,
        toc,
        editUrl: guideEditUrl
      })
    );
    const guideMd = renderGuideMarkdown(rawMd);
    writeFileEnsureDir(path.join(DOCS_OUT_DIR, 'guides', `${guide.slug}.md`), guideMd);
    mdMirrorCount++;
    sitemapPaths.push(`/docs/guides/${guide.slug}/`);
    builtGuides.push({ ...guide, markdown: guideMd });

    writeFileEnsureDir(
      path.join(DOCS_OUT_DIR, 'guides', guide.slug, 'index.md'),
      rawMd
    );

    searchIndex.push({
      id: `guide-${guide.slug}`,
      type: 'guide',
      group: 'Guides',
      title: guide.title,
      summary: guide.summary,
      headings: headings.slice(0, 12),
      url: `/docs/guides/${guide.slug}/`,
      badge: 'Guide'
    });
  }

  // 5. Add homepage sections to search index
  for (const sec of HOMEPAGE_SECTIONS) {
    searchIndex.push({
      id: sec.id,
      type: 'section',
      group: 'Sections',
      title: sec.title,
      summary: sec.summary,
      headings: sec.headings,
      url: sec.url,
      badge: 'Home'
    });
  }

  // 6. Write public/search-index.json and check size budget (< 150 KB)
  const indexJson = JSON.stringify(searchIndex, null, 2);
  const indexBytes = Buffer.byteLength(indexJson, 'utf8');
  if (indexBytes >= 150 * 1024) {
    throw new Error(`search-index.json exceeds 150 KB limit (${indexBytes} bytes)`);
  }
  writeFileEnsureDir(path.join(PUBLIC_DIR, 'search-index.json'), indexJson);

  // 7. Write public/llms.txt, public/llms-full.txt (with size budget), and public/sitemap.xml
  const llmsTxt = renderLlmsTxt(commands, builtGuides);
  writeFileEnsureDir(path.join(PUBLIC_DIR, 'llms.txt'), llmsTxt);

  const llmsFullTxt = renderLlmsFullTxt({ indexMd, commands, builtGuides });
  const llmsFullBytes = Buffer.byteLength(llmsFullTxt, 'utf8');
  if (llmsFullBytes >= LLMS_FULL_MAX_BYTES) {
    throw new Error(
      `llms-full.txt exceeds ${Math.round(LLMS_FULL_MAX_BYTES / 1024)} KB limit (${llmsFullBytes} bytes)`
    );
  }
  writeFileEnsureDir(path.join(PUBLIC_DIR, 'llms-full.txt'), llmsFullTxt);

  const sitemapXml = renderSitemapXml(sitemapPaths);
  writeFileEnsureDir(path.join(PUBLIC_DIR, 'sitemap.xml'), sitemapXml);

  console.log(
    `Built static docs: ${commands.length} CLI command pages, ${builtGuides.length} guides, ` +
      `${mdMirrorCount} docs .md mirrors + index.md, ` +
      `llms.txt (${(Buffer.byteLength(llmsTxt, 'utf8') / 1024).toFixed(1)} KB), ` +
      `llms-full.txt (${(llmsFullBytes / 1024).toFixed(1)} KB), ` +
      `sitemap.xml (${sitemapPaths.length} URLs), ` +
      `search-index.json (${searchIndex.length} records, ${(indexBytes / 1024).toFixed(1)} KB)`
  );
}

buildDocs();
