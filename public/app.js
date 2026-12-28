import { evaluateTrust } from "./okf-parser.js";

// ==========================================
// OKF-go CLI Homepage Interactive Logic
// Install Switcher, CLI Preview, Integrations, BFS Graph & Playground
// ==========================================

document.addEventListener('DOMContentLoaded', () => {

    // Helper: accessible keyboard arrow navigation for tablists
    function enableTablistKeyboardNav(tabs) {
        tabs.forEach((tab, idx) => {
            tab.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                const dir = e.key === 'ArrowRight' ? 1 : -1;
                const nextIdx = (idx + dir + tabs.length) % tabs.length;
                tabs[nextIdx].focus();
                tabs[nextIdx].click();
            });
        });
    }

    // 0. THEME SWITCHER
    const themeToggleBtn = document.getElementById('theme-toggle');
    let redrawCanvas = null;

    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
            const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            if (typeof redrawCanvas === 'function') {
                redrawCanvas();
            }
        });
    }

    // 1. COPY TO CLIPBOARD HANDLER
    const copyButtons = document.querySelectorAll('.btn-copy');
    copyButtons.forEach(button => {
        button.addEventListener('click', () => {
            const directText = button.getAttribute('data-copy-text');
            let textToCopy = directText ? directText.trim() : '';

            if (!textToCopy) {
                const targetId = button.getAttribute('data-copy-target');
                let targetEl = targetId ? document.getElementById(targetId) : button.previousElementSibling;

                if (targetEl && targetEl.tagName === 'PRE') {
                    const codeEl = targetEl.querySelector('code');
                    if (codeEl) targetEl = codeEl;
                }
                if (!targetEl) return;
                textToCopy = targetEl.innerText.trim();
            }

            if (!textToCopy) return;

            navigator.clipboard.writeText(textToCopy)
                .then(() => {
                    const copyText = button.querySelector('.copy-text');
                    const copyIcon = button.querySelector('.copy-icon');
                    const originalColor = button.style.color;
                    button.style.color = '#38bdf8';

                    if (copyText) {
                        const originalText = copyText.innerText;
                        copyText.innerText = 'Copied!';
                        setTimeout(() => {
                            copyText.innerText = originalText;
                            button.style.color = originalColor;
                        }, 1800);
                    } else if (copyIcon) {
                        const originalSvg = copyIcon.innerHTML;
                        copyIcon.innerHTML = '<polyline points="20 6 9 17 4 12"></polyline>';
                        setTimeout(() => {
                            copyIcon.innerHTML = originalSvg;
                            button.style.color = originalColor;
                        }, 1800);
                    }
                })
                .catch(err => {
                    console.error('Failed to copy text:', err);
                });
        });
    });

    // 1B. COPY AS MARKDOWN HANDLER (Docs pages)
    const markdownCache = new Map();
    const copyMarkdownButtons = document.querySelectorAll('.btn-copy-markdown');
    copyMarkdownButtons.forEach(button => {
        let resetTimer = null;
        const labelEl = button.querySelector('.copy-md-text');
        const originalLabel = labelEl ? labelEl.textContent : 'Copy as Markdown';

        const showButtonFeedback = (message, stateClass, durationMs) => {
            if (resetTimer) {
                clearTimeout(resetTimer);
            }
            button.classList.remove('is-copied', 'is-error');
            if (stateClass) {
                button.classList.add(stateClass);
            }
            if (labelEl) {
                labelEl.textContent = message;
            }
            resetTimer = setTimeout(() => {
                button.classList.remove('is-copied', 'is-error');
                if (labelEl) {
                    labelEl.textContent = originalLabel;
                }
                resetTimer = null;
            }, durationMs);
        };

        button.addEventListener('click', async () => {
            const mdUrl = button.getAttribute('data-markdown-url');
            if (!mdUrl) return;

            let markdownText = markdownCache.get(mdUrl);
            if (typeof markdownText !== 'string') {
                try {
                    const response = await fetch(mdUrl);
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}`);
                    }
                    markdownText = await response.text();
                    markdownCache.set(mdUrl, markdownText);
                } catch (err) {
                    console.error('Failed to fetch Markdown source:', err);
                    showButtonFeedback('Copy failed', 'is-error', 2400);
                    return;
                }
            }

            if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
                showButtonFeedback('Clipboard blocked', 'is-error', 2400);
                return;
            }

            try {
                await navigator.clipboard.writeText(markdownText);
                showButtonFeedback('Copied!', 'is-copied', 1800);
            } catch (err) {
                console.error('Failed to write Markdown to clipboard:', err);
                showButtonFeedback('Clipboard blocked', 'is-error', 2400);
            }
        });
    });

    // 1C. DOCS TABLE OF CONTENTS SCROLL-SPY
    const tocLinks = Array.from(document.querySelectorAll('.docs-toc-link[data-toc-target]'));
    if (tocLinks.length > 0) {
        const headingEntries = [];
        const seenHeadingIds = new Set();

        tocLinks.forEach(link => {
            const id = link.getAttribute('data-toc-target');
            if (!id || seenHeadingIds.has(id)) return;
            const headingEl = document.getElementById(id);
            if (headingEl) {
                seenHeadingIds.add(id);
                headingEntries.push({ id, el: headingEl });
            }
        });

        if (headingEntries.length > 0) {
            let activeHeadingId = headingEntries[0].id;
            const setActiveTocLink = (id) => {
                if (!id) return;
                activeHeadingId = id;
                tocLinks.forEach(link => {
                    const isActive = link.getAttribute('data-toc-target') === id;
                    link.classList.toggle('active', isActive);
                    if (isActive) {
                        link.setAttribute('aria-current', 'location');
                    } else {
                        link.removeAttribute('aria-current');
                    }
                });
            };

            tocLinks.forEach(link => {
                link.addEventListener('click', () => {
                    const id = link.getAttribute('data-toc-target');
                    if (id) setActiveTocLink(id);
                    const mobileToc = link.closest('.docs-toc-mobile');
                    if (mobileToc && mobileToc.open) {
                        mobileToc.open = false;
                    }
                });
            });

            if (typeof IntersectionObserver === 'function') {
                const visibleIds = new Set();
                const tocObserver = new IntersectionObserver(
                    (entries) => {
                        entries.forEach(entry => {
                            if (entry.isIntersecting) {
                                visibleIds.add(entry.target.id);
                            } else {
                                visibleIds.delete(entry.target.id);
                            }
                        });

                        const firstVisible = headingEntries.find(h => visibleIds.has(h.id));
                        if (firstVisible) {
                            setActiveTocLink(firstVisible.id);
                            return;
                        }

                        // Fallback to the last heading scrolled above the viewport fold
                        let fallbackId = headingEntries[0].id;
                        for (const item of headingEntries) {
                            if (item.el.getBoundingClientRect().top <= 120) {
                                fallbackId = item.id;
                            } else {
                                break;
                            }
                        }
                        if (fallbackId !== activeHeadingId) {
                            setActiveTocLink(fallbackId);
                        }
                    },
                    {
                        rootMargin: '-80px 0px -65% 0px',
                        threshold: [0, 1]
                    }
                );

                headingEntries.forEach(item => tocObserver.observe(item.el));
            }
        }
    }

    // 2. HERO INSTALL METHOD SWITCHER
    const installOptions = {
        shell: {
            cmd: 'curl -sSfL https://okfgo.dev/install.sh | sh',
            multiline: false,
            hint: 'Installs a SHA-256 verified, zero-dependency binary. Pre-built archives are also on <a href="https://github.com/abcubed3/okf/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>.'
        },
        docker: {
            cmd: 'docker run --rm -v "$(pwd):/bundle:ro" ghcr.io/abcubed3/okf:latest lint /bundle',
            multiline: false,
            hint: 'Runs the official container image from <a href="https://ghcr.io/abcubed3/okf" target="_blank" rel="noopener noreferrer">GitHub Container Registry</a> against your local bundle.'
        },
        windows: {
            cmd: 'curl -sSfL https://okfgo.dev/install.sh | sh',
            multiline: false,
            hint: 'Run in <strong>Git Bash</strong> (or WSL) to install the SHA-256 verified <code>okf.exe</code> binary, or download the pre-built Windows archive from <a href="https://github.com/abcubed3/okf/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>.'
        },
        go: {
            cmd: 'go install github.com/abcubed3/okf/cmd/okf@latest',
            multiline: false,
            hint: 'Builds and installs <code>okf</code> directly into your <code>$GOBIN</code> (requires Go 1.27+).'
        },
        agent: {
            cmd: `Install OKF in this workspace:
1. Install the CLI via 'curl -sSfL https://okfgo.dev/install.sh | sh' (or 'go install github.com/abcubed3/okf/cmd/okf@latest').
2. Configure the workspace Agent Skill and MCP server with 'okf agent setup --agent auto --bundle ./knowledge'.
3. Verify with 'okf --help' and report the installed version and configured integrations.`,
            multiline: true,
            hint: 'Paste this prompt into Claude Code, Cursor, or Antigravity to install the CLI, Agent Skill, and MCP server automatically.'
        }
    };

    const installTabs = Array.from(document.querySelectorAll('.install-tab'));
    const installCommandEl = document.getElementById('install-command');
    const installHintEl = document.getElementById('install-hint');
    const installPanelEl = document.getElementById('install-panel');

    if (installTabs.length && installCommandEl && installHintEl) {
        enableTablistKeyboardNav(installTabs);
        installTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const key = tab.getAttribute('data-install');
                const opt = installOptions[key];
                if (!opt) return;

                installTabs.forEach(t => {
                    t.classList.remove('active');
                    t.setAttribute('aria-selected', 'false');
                });
                tab.classList.add('active');
                tab.setAttribute('aria-selected', 'true');
                if (installPanelEl) {
                    installPanelEl.setAttribute('aria-labelledby', tab.id);
                }

                installCommandEl.textContent = opt.cmd;
                installCommandEl.classList.toggle('is-multiline', opt.multiline);
                installHintEl.innerHTML = opt.hint;
            });
        });
    }

    // 3. INTERACTIVE CLI SIMULATOR
    const terminalTabs = Array.from(document.querySelectorAll('.terminal-tabs .tab-btn'));
    const terminalCommandText = document.getElementById('terminal-command-text');
    const terminalOutputText = document.getElementById('terminal-output-text');
    const terminalPanel = document.getElementById('terminal-content');

    const terminalScripts = {
        'tab-harvest': {
            command: 'okf harvest db --driver postgres --conn "$DATABASE_URL" --output ./knowledge/tables',
            output: `Connecting to PostgreSQL public schema...
Inspecting tables and foreign keys...
  <span class="ansi-green">[NEW]</span> knowledge/tables/users.md (4 columns)
  <span class="ansi-green">[NEW]</span> knowledge/tables/orders.md (5 columns, links to users.md)

<span class="ansi-bold ansi-green">Harvested 2 database table concepts into ./knowledge/tables</span>`
        },
        'tab-lint': {
            command: 'okf lint ./knowledge',
            output: `Linting OKF bundle at <span class="ansi-bold">./knowledge</span> (OKF Spec v0.3)...
<span class="ansi-green">[PASS]</span>  tables/users.md: schema &amp; relative links valid
<span class="ansi-green">[PASS]</span>  tables/orders.md: human-reviewed verification current
<span class="ansi-green">[PASS]</span>  metrics/mrr.md: provenance &amp; freshness confirmed

Validation complete: <span class="ansi-green">0 errors</span>, <span class="ansi-green">0 warnings</span>.`
        },
        'tab-skill': {
            command: 'okf skill export --bundle ./knowledge --output .agents/skills/warehouse/SKILL.md',
            output: `Reading OKF bundle from <span class="ansi-bold">./knowledge</span> (14 concepts)...
  <span class="ansi-green">[OK]</span> Schema fidelity rules &amp; concept index compiled
  <span class="ansi-green">[OK]</span> 2 certified SQL queries embedded (MRR, Churn)
  <span class="ansi-green">[OK]</span> Trust tiers &amp; freshness dates attached

<span class="ansi-bold ansi-green">Exported Agent Skill to .agents/skills/warehouse/SKILL.md</span>`
        },
        'tab-mcp': {
            command: 'okf mcp --bundle ./knowledge --transport stdio',
            output: `<span class="ansi-bold">Starting OKF MCP Server (stdio)...</span>
<span class="ansi-green">Registered Tools:</span>
  &bull; list_concepts / search_concepts / get_concept
  &bull; assemble_context   (bounded BFS graph context)
  &bull; export_agent_skill (compile SKILL.md on demand)
  &bull; ask_knowledge_base (grounded Q&amp;A with citations)

<span class="ansi-cyan">Ready for MCP client requests on stdin...</span>`
        },
        'tab-ask': {
            command: 'okf ask "How do we calculate monthly recurring revenue?" --bundle ./knowledge',
            output: `Seed concept: <span class="ansi-cyan">metrics/mrr</span> &rarr; traversed <span class="ansi-bold">attestations/mrr_query, tables/subscriptions</span>
------------------------------------------------------------------------
Use the human-reviewed attestation query (<span class="ansi-cyan">finance@company.com</span>):

<span class="ansi-blue">SELECT</span> DATE_TRUNC(created_at, MONTH) <span class="ansi-blue">AS</span> month, SUM(amount) <span class="ansi-blue">AS</span> mrr
<span class="ansi-blue">FROM</span> analytics.subscriptions <span class="ansi-blue">WHERE</span> status = 'active' <span class="ansi-blue">GROUP BY</span> 1;

<span class="ansi-muted">Sources: [metrics/mrr], [attestations/mrr_query] (fresh until 2027-01-01)</span>`
        }
    };

    let typingTimeoutId = null;
    const terminalCopyBtn = document.getElementById('btn-copy-terminal');

    function runTerminalSimulation(tabId) {
        const script = terminalScripts[tabId];
        if (!script || !terminalCommandText || !terminalOutputText) return;

        if (terminalCopyBtn) {
            terminalCopyBtn.setAttribute('data-copy-text', script.command);
        }

        if (typingTimeoutId) {
            clearTimeout(typingTimeoutId);
            typingTimeoutId = null;
        }

        terminalCommandText.textContent = '';
        terminalOutputText.innerHTML = '';

        let index = 0;
        const cmdStr = script.command;

        function typeChar() {
            if (index < cmdStr.length) {
                terminalCommandText.textContent += cmdStr.charAt(index);
                index++;
                typingTimeoutId = setTimeout(typeChar, 16);
            } else {
                typingTimeoutId = setTimeout(() => {
                    terminalOutputText.innerHTML = script.output;
                    typingTimeoutId = null;
                }, 100);
            }
        }

        typeChar();
    }

    if (terminalTabs.length) {
        enableTablistKeyboardNav(terminalTabs);
        runTerminalSimulation('tab-harvest');

        terminalTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                terminalTabs.forEach(t => {
                    t.classList.remove('active');
                    t.setAttribute('aria-selected', 'false');
                });
                tab.classList.add('active');
                tab.setAttribute('aria-selected', 'true');
                if (terminalPanel) {
                    terminalPanel.setAttribute('aria-labelledby', tab.id);
                }
                runTerminalSimulation(tab.id);
            });
        });
    }

    // 4. INTEGRATIONS TAB SWITCHER
    const integrationSnippets = {
        mcp: {
            desc: 'Automatically install workspace skills and register the local OKF MCP server for Claude Code, Claude Desktop, Cursor, or Antigravity.',
            code: `# Install skills and register MCP for Claude Code and Cursor
okf agent setup --agent claude,cursor --bundle ./knowledge

# Preview changes safely without modifying any files
okf agent setup --agent auto --bundle ./knowledge --dry-run`,
            note: 'Need manual configuration for a custom MCP client? Add an <code>mcpServers</code> entry for <code>"okf-knowledge"</code> with <code>"command": "okf"</code> and <code>"args": ["mcp", "--bundle", "./knowledge"]</code> to your <code>mcp.json</code>.'
        },
        skill: {
            desc: 'Install the official OKF authoring skill into your workspace, or compile your own bundle into a domain <code>SKILL.md</code>.',
            code: `# 1. Teach your coding agent how to author & lint OKF v0.3 files
okf skill install
# (Or without the CLI: npx skills add https://github.com/abcubed3/okf/skills)

# 2. Compile your team's OKF bundle into a domain-specific skill
okf skill export --bundle ./knowledge --output .agents/skills/domain/SKILL.md --name "domain"`
        },
        ci: {
            desc: 'Enforce schema validity, unbroken Markdown links, and metadata freshness on every pull request with GitHub Actions.',
            code: `name: OKF Lint
on: [push, pull_request]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: abcubed3/okf@v1
        with:
          path: "./knowledge"`
        },
        docker: {
            desc: 'Host a shared HTTP MCP server for your team using the official container image.',
            code: `services:
  okf-mcp:
    image: ghcr.io/abcubed3/okf:latest
    command: mcp --bundle /bundle --transport http --bind 0.0.0.0 --port 8080
    environment:
      OKF_MCP_TOKEN: "\${OKF_MCP_TOKEN:-change-me}"
    ports:
      - "127.0.0.1:8080:8080"
    volumes:
      - ./knowledge:/bundle:ro`
        }
    };

    const integrationTabs = Array.from(document.querySelectorAll('.integration-tab'));
    const integrationDescEl = document.getElementById('integration-desc');
    const integrationCodeEl = document.getElementById('integration-code');
    const integrationNoteEl = document.getElementById('integration-note');
    const integrationPanelEl = document.getElementById('integration-panel');

    if (integrationTabs.length && integrationDescEl && integrationCodeEl) {
        enableTablistKeyboardNav(integrationTabs);
        integrationTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const key = tab.getAttribute('data-integration');
                const item = integrationSnippets[key];
                if (!item) return;

                integrationTabs.forEach(t => {
                    t.classList.remove('active');
                    t.setAttribute('aria-selected', 'false');
                });
                tab.classList.add('active');
                tab.setAttribute('aria-selected', 'true');
                if (integrationPanelEl) {
                    integrationPanelEl.setAttribute('aria-labelledby', tab.id);
                }

                integrationDescEl.innerHTML = item.desc;
                integrationCodeEl.textContent = item.code;
                if (integrationNoteEl) {
                    if (item.note) {
                        integrationNoteEl.innerHTML = item.note;
                        integrationNoteEl.hidden = false;
                    } else {
                        integrationNoteEl.innerHTML = '';
                        integrationNoteEl.hidden = true;
                    }
                }
            });
        });
    }

    // 5. INTERACTIVE BFS GRAPH ANIMATION (CANVAS)
    const canvas = document.getElementById('graph-canvas');
    const bfsButton = document.getElementById('btn-run-bfs');
    const bfsStatus = document.getElementById('bfs-status-text');

    if (canvas && bfsButton) {
        const ctx = canvas.getContext('2d');

        const nodes = [
            { id: 'tables/orders', label: 'orders', type: 'Seed', rx: 0.5, ry: 0.5, r: 22, color: '#00f2fe', state: 'idle' },
            { id: 'tables/users', label: 'users', type: 'Table', rx: 0.23, ry: 0.28, r: 18, color: '#3b82f6', state: 'idle' },
            { id: 'apis/create_user', label: 'create_user', type: 'API', rx: 0.16, ry: 0.74, r: 18, color: '#a78bfa', state: 'idle' },
            { id: 'playbooks/db_cleanup', label: 'db_cleanup', type: 'Playbook', rx: 0.77, ry: 0.28, r: 18, color: '#f472b6', state: 'idle' },
            { id: 'tables/transactions', label: 'transactions', type: 'Table', rx: 0.82, ry: 0.74, r: 18, color: '#3b82f6', state: 'idle' }
        ];

        const edges = [
            { from: 'tables/orders', to: 'tables/users', state: 'idle' },
            { from: 'tables/users', to: 'apis/create_user', state: 'idle' },
            { from: 'tables/orders', to: 'playbooks/db_cleanup', state: 'idle' },
            { from: 'playbooks/db_cleanup', to: 'tables/transactions', state: 'idle' }
        ];

        let hoveredNode = null;

        function drawGraph() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const isLight = document.documentElement.getAttribute('data-theme') === 'light';

            nodes.forEach(n => {
                n.x = n.rx * canvas.width;
                n.y = n.ry * canvas.height;
            });

            edges.forEach(edge => {
                const fromNode = nodes.find(n => n.id === edge.from);
                const toNode = nodes.find(n => n.id === edge.to);

                ctx.beginPath();
                ctx.moveTo(fromNode.x, fromNode.y);
                ctx.lineTo(toNode.x, toNode.y);

                if (edge.state === 'traversed') {
                    ctx.strokeStyle = isLight ? '#0284c7' : '#00f2fe';
                    ctx.lineWidth = 2.5;
                } else if (edge.state === 'traversing') {
                    ctx.strokeStyle = isLight ? '#7c3aed' : '#a78bfa';
                    ctx.lineWidth = 2.5;
                } else {
                    ctx.strokeStyle = isLight ? 'rgba(148, 163, 184, 0.45)' : 'rgba(255, 255, 255, 0.14)';
                    ctx.lineWidth = 1.5;
                }
                ctx.stroke();
            });

            nodes.forEach(node => {
                ctx.beginPath();
                ctx.arc(node.x, node.y, node.r, 0, 2 * Math.PI);

                const isHovered = hoveredNode && hoveredNode.id === node.id;

                if (node.state === 'active' || isHovered) {
                    ctx.fillStyle = node.color;
                    ctx.shadowColor = node.color;
                    ctx.shadowBlur = isLight ? 8 : 14;
                } else if (node.state === 'completed') {
                    ctx.fillStyle = isLight ? '#ffffff' : '#1e293b';
                    ctx.strokeStyle = node.color;
                    ctx.lineWidth = 2;
                    ctx.shadowBlur = 0;
                } else {
                    ctx.fillStyle = isLight ? '#f1f5f9' : '#0f172a';
                    ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.5)' : 'rgba(255, 255, 255, 0.22)';
                    ctx.lineWidth = 1.5;
                    ctx.shadowBlur = 0;
                }

                ctx.fill();
                if (node.state !== 'active' && !isHovered) {
                    ctx.stroke();
                }
                ctx.shadowBlur = 0;

                ctx.fillStyle = (node.state === 'active' || isHovered)
                    ? '#060913'
                    : (isLight ? '#0f172a' : '#f8fafc');
                ctx.font = '600 11px JetBrains Mono';
                ctx.textAlign = 'center';
                ctx.fillText(node.label, node.x, node.y + 4);

                ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
                ctx.font = '600 9px Outfit';
                ctx.fillText(node.type.toUpperCase(), node.x, node.y - node.r - 6);
            });
        }

        redrawCanvas = drawGraph;

        function resizeCanvas() {
            const container = canvas.parentElement;
            canvas.width = container.clientWidth;
            canvas.height = container.clientHeight || 270;
            drawGraph();
        }

        window.addEventListener('resize', resizeCanvas);

        canvas.addEventListener('mousemove', (e) => {
            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            let found = null;
            for (const node of nodes) {
                const dx = mouseX - node.x;
                const dy = mouseY - node.y;
                if (Math.sqrt(dx * dx + dy * dy) <= node.r) {
                    found = node;
                    break;
                }
            }

            if (hoveredNode !== found) {
                hoveredNode = found;
                canvas.style.cursor = found ? 'pointer' : 'default';
                drawGraph();
            }
        });

        resizeCanvas();

        let animationRunning = false;

        function setStepState(stepIdx, className) {
            const stepEl = document.getElementById(`step-${stepIdx}`);
            if (stepEl) {
                stepEl.classList.remove('active', 'completed');
                if (className) stepEl.classList.add(className);
            }
        }

        bfsButton.addEventListener('click', () => {
            if (animationRunning) return;
            animationRunning = true;
            bfsButton.disabled = true;
            bfsButton.textContent = 'Traversing...';

            nodes.forEach(n => { n.state = 'idle'; });
            edges.forEach(e => { e.state = 'idle'; });
            [0, 1, 2].forEach(i => setStepState(i, ''));

            const steps = [
                () => {
                    nodes[0].state = 'active';
                    if (bfsStatus) bfsStatus.textContent = 'Seed selected: tables/orders';
                    setStepState(0, 'active');
                },
                () => {
                    nodes[0].state = 'completed';
                    edges[0].state = 'traversing';
                    edges[2].state = 'traversing';
                    nodes[1].state = 'active';
                    nodes[3].state = 'active';
                    if (bfsStatus) bfsStatus.textContent = 'Following depth-1 Markdown links...';
                    setStepState(0, 'completed');
                    setStepState(1, 'active');
                },
                () => {
                    nodes[1].state = 'completed';
                    nodes[3].state = 'completed';
                    edges[0].state = 'traversed';
                    edges[2].state = 'traversed';
                    edges[1].state = 'traversing';
                    edges[3].state = 'traversing';
                    nodes[2].state = 'active';
                    nodes[4].state = 'active';
                    if (bfsStatus) bfsStatus.textContent = 'Following depth-2 Markdown links...';
                    setStepState(1, 'completed');
                    setStepState(2, 'active');
                },
                () => {
                    nodes[2].state = 'completed';
                    nodes[4].state = 'completed';
                    edges[1].state = 'traversed';
                    edges[3].state = 'traversed';
                    if (bfsStatus) {
                        const starterDocs = typeof PLAYGROUND_TEMPLATES === 'object' && PLAYGROUND_TEMPLATES
                            ? Object.values(PLAYGROUND_TEMPLATES).filter(Boolean)
                            : [];
                        const totalChars = starterDocs.reduce((sum, doc) => sum + doc.length, 0);
                        const totalBytes = starterDocs.reduce((sum, doc) => sum + utf8ByteLength(doc), 0);
                        const totalTokens = Math.floor(totalBytes / 4);
                        if (totalChars > 0) {
                            bfsStatus.textContent = `Assembled ${starterDocs.length} linked concepts (~${totalTokens.toLocaleString()} tokens · ${totalChars.toLocaleString()} chars) in 38µs.`;
                        } else {
                            bfsStatus.textContent = 'Assembled 5 linked concepts in 38µs.';
                        }
                    }
                    setStepState(2, 'completed');

                    setTimeout(() => {
                        bfsButton.disabled = false;
                        bfsButton.textContent = 'Animate Traversal';
                        animationRunning = false;
                    }, 900);
                }
            ];

            let currentStep = 0;
            function runNext() {
                if (currentStep < steps.length) {
                    steps[currentStep]();
                    drawGraph();
                    currentStep++;
                    setTimeout(runNext, 950);
                }
            }
            runNext();
        });
    }

    // 6. LIVE CONCEPT PARSER PLAYGROUND (WASM WORKER + HEURISTIC FALLBACK)
    const playgroundSection = document.getElementById('playground');
    const playgroundTextarea = document.getElementById('playground-textarea');
    const parserStatus = document.getElementById('parser-status');
    const templateTabsContainer = document.getElementById('template-tabs');
    const templateTabs = templateTabsContainer ? Array.from(templateTabsContainer.querySelectorAll('[role="tab"]')) : [];
    const encodingSelect = document.getElementById('encoding-select');
    const resetBtn = document.getElementById('reset-btn');
    const engineStatusPill = document.getElementById('engine-status-pill');
    const engineStatusText = document.getElementById('engine-status-text');
    const copyOutputBtn = document.getElementById('copy-output-btn');
    const downloadOutputBtn = document.getElementById('download-output-btn');
    const shareUrlBtn = document.getElementById('share-url-btn');
    const copyCliBtn = document.getElementById('copy-cli-btn');
    const actionFeedback = document.getElementById('playground-action-feedback');
    const tokenCharCountEl = document.getElementById('token-char-count');
    const editorEncodingBadgeEl = document.getElementById('editor-encoding-badge');
    const formatSwitcher = document.getElementById('format-switcher');
    const formatTabs = formatSwitcher ? Array.from(formatSwitcher.querySelectorAll('[role="tab"]')) : [];

    const tokFmEl = document.getElementById('tok-fm');
    const tokBodyEl = document.getElementById('tok-body');
    const tokTotalEl = document.getElementById('tok-total');
    const tokProgressbar = document.getElementById('tok-progressbar');
    const tokBarFm = document.getElementById('tok-bar-fm');
    const tokBarBody = document.getElementById('tok-bar-body');
    const diagnosticsBanner = document.getElementById('playground-diagnostics');
    const parsedOutputContainer = document.getElementById('parsed-output-container');

    const viewSummary = document.getElementById('view-summary');
    const viewXml = document.getElementById('view-xml');
    const viewMarkdown = document.getElementById('view-markdown');

    const outId = document.getElementById('out-id');
    const outVersion = document.getElementById('out-version');
    const outType = document.getElementById('out-type');
    const outTitle = document.getElementById('out-title');
    const outDesc = document.getElementById('out-desc');
    const outStatus = document.getElementById('out-status');
    const outStale = document.getElementById('out-stale');
    const outVerified = document.getElementById('out-verified');
    const outResource = document.getElementById('out-resource');
    const outTags = document.getElementById('out-tags');
    const outSources = document.getElementById('out-sources');
    const outLinks = document.getElementById('out-links');
    const outBody = document.getElementById('out-body');
    const outXml = document.getElementById('out-xml');
    const outMarkdown = document.getElementById('out-markdown');

    const DEFAULT_MAX_TOKENS = 4000;
    const MAX_SHARE_HASH_BYTES = 8192;
    const WASM_INIT_TIMEOUT_MS = 30000;
    const WASM_PARSE_TIMEOUT_MS = 5000;
    const WASM_ASSET_VERSION = '0.3.0';

    const PLAYGROUND_TEMPLATES = {
        metric: playgroundTextarea ? playgroundTextarea.value : '',
        table: `---
type: "PostgreSQL Table"
title: "Customer Subscriptions"
description: "Canonical billing state for active, trialing, and canceled customer plans."
resource: "public.subscriptions"
tags: [billing, postgres, core]
status: "stable"
stale_after: "2027-03-01T00:00:00Z"

sources:
  - id: "billing-ddl"
    resource: "https://github.com/acme/billing/blob/main/migrations/001_subscriptions.sql"
    title: "Subscriptions DDL Migration"

generated:
  by: "okf-harvester/v0.3"
  at: "2026-08-10T09:00:00Z"

verified:
  - by: "human:staff-db-eng@company.com"
    at: "2026-08-10T10:30:00Z"
---

# Customer Subscriptions

Stores one row per active or historical subscription contract.[^billing-ddl]
Joined by [Monthly Recurring Revenue (MRR)](/metrics/monthly_recurring_revenue_mrr.md) and [Users](/tables/users.md).

| Column | Type | Notes |
| --- | --- | --- |
| \`id\` | \`uuid\` | Primary key |
| \`account_id\` | \`uuid\` | Foreign key to \`public.accounts\` |
| \`mrr_cents\` | \`bigint\` | Normalized monthly amount in USD cents |
| \`status\` | \`text\` | \`trialing\`, \`active\`, \`past_due\`, \`canceled\` |

[^billing-ddl]: Subscriptions DDL Migration
`,
        api: `---
type: "API Endpoint"
title: "POST /v1/invoices/preview"
description: "Computes prorated invoice line items before committing a plan upgrade."
resource: "POST /v1/invoices/preview"
tags: [api, billing, rest]
status: "stable"
stale_after: "2027-02-15T00:00:00Z"

sources:
  - id: "openapi-spec"
    resource: "https://api.company.com/openapi/v1/billing.yaml"
    title: "Billing OpenAPI v1 Specification"

generated:
  by: "okf-harvester/v0.3"
  at: "2026-08-12T14:00:00Z"

verified:
  - by: "process:openapi-ci-validator"
    at: "2026-08-12T14:05:00Z"
---

# POST /v1/invoices/preview

Returns a deterministic preview of upcoming charges without mutating [Customer Subscriptions](/tables/customer_subscriptions.md).[^openapi-spec]

## Request Parameters

- \`subscription_id\` (string, required): Target subscription UUID.
- \`price_id\` (string, required): New Stripe/internal price identifier.
- \`proration_behavior\` (string, optional): Defaults to \`create_prorations\`.

[^openapi-spec]: Billing OpenAPI v1 Specification
`,
        playbook: `---
type: "Playbook"
title: "Billing Webhook Lag Mitigation"
description: "Incident response runbook for Stripe webhook queue lag exceeding 5 minutes."
resource: "runbooks/billing-webhook-lag"
tags: [incident, sre, billing]
status: "stable"
stale_after: "2027-01-15T00:00:00Z"

sources:
  - id: "postmortem-241"
    resource: "https://internal.company.com/incidents/inc-241"
    title: "INC-241 Webhook Queue Saturation Postmortem"

verified:
  - by: "human:oncall-sre@company.com"
    at: "2026-08-15T16:40:00Z"
---

# Billing Webhook Lag Mitigation

Follow these steps when \`billing_webhook_consumer_lag_seconds > 300\`.[^postmortem-241]

1. Inspect dead-letter volume and database locks on [Customer Subscriptions](/tables/customer_subscriptions.md).
2. Scale \`billing-webhook-worker\` replicas from 4 to 12.
3. Reconcile missed events via [MRR Query](/attestations/mrr_query.md).

[^postmortem-241]: INC-241 Webhook Queue Saturation Postmortem
`,
        attested_computation: `---
type: "Attested Computation"
title: "Monthly Recurring Revenue SQL Query"
description: "Sanctioned read-only SQL query calculating active MRR in USD."
resource: "analytics.mrr_daily"
runtime: "postgres"
tags: [sql, attested, finance]
status: "stable"
stale_after: "2027-01-01T00:00:00Z"
parameters:
  - name: "as_of_date"
    type: "date"
    required: true
executor:
  resource: "executors/postgres-readonly.sh"
  receipt: ["row_count", "sha256_result"]
attester:
  resource: "attesters/mrr_reconcile.py"

sources:
  - id: "finance-close"
    resource: "https://docs.company.com/finance/mrr-policy"
    title: "Finance MRR Recognition Policy"

verified:
  - by: "human:vp-finance-data@company.com"
    at: "2026-08-18T11:00:00Z"
---

# Computation

\`\`\`sql
SELECT
  date_trunc('month', $1::date) AS revenue_month,
  SUM(mrr_cents) / 100.0 AS total_mrr_usd
FROM public.subscriptions
WHERE status = 'active';
\`\`\`

Reconciles [Monthly Recurring Revenue (MRR)](/metrics/monthly_recurring_revenue_mrr.md) against [Customer Subscriptions](/tables/customer_subscriptions.md).[^finance-close]

[^finance-close]: Finance MRR Recognition Policy
`,
    };

    const state = {
        activeTemplate: 'metric',
        activeView: 'summary',
        encoding: encodingSelect ? encodingSelect.value : 'o200k_base',
        engineMode: 'idle', // 'idle' | 'loading' | 'wasm' | 'fallback'
        wasmCanRetry: false,
        lastValidResult: null,
        latestResult: null,
        worker: null,
        workerReady: false,
        workerInitTimer: null,
        pendingReqId: 0,
        pendingTimers: new Map(),
        debounceTimer: null,
        feedbackTimer: null,
    };
    let playgroundObserver = null;

    function showActionFeedback(message, type = 'info', duration = 4000) {
        if (!actionFeedback) return;
        if (state.feedbackTimer) {
            clearTimeout(state.feedbackTimer);
            state.feedbackTimer = null;
        }
        actionFeedback.textContent = message;
        actionFeedback.className = 'playground-feedback';
        if (type === 'error') actionFeedback.classList.add('is-error');
        if (type === 'warning') actionFeedback.classList.add('is-warning');
        actionFeedback.hidden = false;
        if (duration > 0) {
            state.feedbackTimer = setTimeout(() => {
                actionFeedback.hidden = true;
            }, duration);
        }
    }

    function setActiveTemplateTab(templateKey) {
        if (!PLAYGROUND_TEMPLATES[templateKey]) return;
        state.activeTemplate = templateKey;
        templateTabs.forEach(tab => {
            const isActive = tab.getAttribute('data-template') === templateKey;
            tab.classList.toggle('active', isActive);
            tab.setAttribute('aria-selected', String(isActive));
        });
    }

    function setEngineStatus(mode, text) {
        state.engineMode = mode;
        if (!engineStatusPill || !engineStatusText) return;
        engineStatusPill.classList.remove('engine-wasm', 'engine-loading', 'engine-fallback');
        if (mode === 'wasm') {
            engineStatusPill.classList.add('engine-wasm');
        } else if (mode === 'fallback') {
            engineStatusPill.classList.add('engine-fallback');
        } else {
            engineStatusPill.classList.add('engine-loading');
        }
        engineStatusText.textContent = text;
        if (mode === 'fallback' && state.wasmCanRetry) {
            engineStatusPill.setAttribute('role', 'button');
            engineStatusPill.setAttribute('tabindex', '0');
            engineStatusPill.setAttribute('title', 'Click to retry WASM initialization');
            engineStatusPill.style.cursor = 'pointer';
        } else {
            engineStatusPill.removeAttribute('role');
            engineStatusPill.removeAttribute('tabindex');
            engineStatusPill.removeAttribute('title');
            engineStatusPill.style.cursor = '';
        }
    }

    function setParserStatus(type, message) {
        if (!parserStatus) return;
        parserStatus.className = 'status-pill';
        parserStatus.classList.add(`status-${type}`);
        parserStatus.textContent = message;
    }

    function utf8ByteLength(str) {
        return new TextEncoder().encode(str || '').length;
    }

    function heuristicTokens(str) {
        return Math.floor(utf8ByteLength(str) / 4);
    }

    function escapeXml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function buildFallbackXML(conceptId, fm, fmRaw, body) {
        const lines = ['<context>', `<concept id="${escapeXml(conceptId)}">`];
        if (fm.type) lines.push(`  <type>${escapeXml(fm.type)}</type>`);
        if (fm.title) lines.push(`  <title>${escapeXml(fm.title)}</title>`);
        if (fm.description) lines.push(`  <description>${escapeXml(fm.description)}</description>`);
        lines.push('  <metadata>');
        (fmRaw || '').trim().split(/\r?\n/).forEach(l => lines.push(`    ${l}`));
        lines.push('  </metadata>');
        lines.push('  <body>');
        lines.push(escapeXml(body));
        lines.push('  </body>');
        lines.push('</concept>', '</context>\n');
        return lines.join('\n');
    }

    function buildFallbackMarkdown(conceptId, fm, fmRaw, body) {
        const lines = [`# Concept: ${conceptId}`];
        if (fm.type) lines.push(`- **Type:** ${fm.type}`);
        if (fm.title) lines.push(`- **Title:** ${fm.title}`);
        if (fm.description) lines.push(`- **Description:** ${fm.description}`);
        lines.push('', '## Metadata', '```yaml', (fmRaw || '').trim(), '```', '', '## Body', body, '', '---', '');
        return lines.join('\n');
    }

    function parseHeuristic(content, encoding) {
        const rawBytes = utf8ByteLength(content);
        const diagnostics = [];

        if (rawBytes > 256 * 1024) {
            return {
                ok: false,
                engine: 'heuristic',
                encoding: 'heuristic',
                diagnostics: [{
                    severity: 'error',
                    line: 1,
                    message: `input size ${rawBytes} bytes exceeds the 262144-byte (256 KB) playground limit`,
                    hint: 'Trim the document below 256 KB or inspect large bundles locally with the okf CLI.',
                }],
                tokens: {
                    frontmatter: 0,
                    body: 0,
                    rawTotal: heuristicTokens(content),
                    xmlTotal: 0,
                    markdownTotal: 0,
                    maxTokens: DEFAULT_MAX_TOKENS,
                    encoding: 'heuristic',
                },
                formats: { xml: '', markdown: '' },
            };
        }

        const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/);
        if (!fmMatch) {
            const startsFence = /^---\r?\n/.test(content);
            return {
                ok: false,
                engine: 'heuristic',
                encoding: 'heuristic',
                hasFrontmatter: startsFence,
                body: content,
                diagnostics: [{
                    severity: 'error',
                    line: startsFence ? content.split(/\r?\n/).length : 1,
                    message: startsFence
                        ? "unclosed frontmatter '---' fence"
                        : "missing YAML frontmatter block enclosed in '---' fences",
                    hint: startsFence
                        ? "Add a closing '---' line after your YAML frontmatter block."
                        : "Start line 1 with '---', add frontmatter fields including 'type', and close with '---'.",
                }],
                tokens: {
                    frontmatter: 0,
                    body: heuristicTokens(content),
                    rawTotal: heuristicTokens(content),
                    xmlTotal: 0,
                    markdownTotal: 0,
                    maxTokens: DEFAULT_MAX_TOKENS,
                    encoding: 'heuristic',
                },
                formats: { xml: '', markdown: '' },
            };
        }

        const fmRaw = fmMatch[1];
        const bodyRaw = fmMatch[2] || '';
        const fm = {};
        const tagsList = [];
        const sourcesList = [];
        const verifiedEntries = [];
        let currentVerified = null;
        let generatedAt = null;
        let section = '';

        fmRaw.split(/\r?\n/).forEach((line, idx) => {
            const lineNum = idx + 2;
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return;
            if (trimmed.startsWith('tags:')) {
                section = 'tags';
            } else if (trimmed.startsWith('sources:')) {
                section = 'sources';
            } else if (trimmed.startsWith('generated:')) {
                section = 'generated';
                const inlineGenAt = trimmed.match(/\bat:\s*(?:"([^"]*)"|'([^']*)'|([^"',}\s]+))/);
                if (inlineGenAt) generatedAt = inlineGenAt[1] ?? inlineGenAt[2] ?? inlineGenAt[3];
            } else if (trimmed.startsWith('verified:')) {
                section = 'verified';
                currentVerified = null;
            } else if (/^[a-zA-Z0-9_-]+:/.test(line)) {
                section = '';
                currentVerified = null;
            }

            if (section === 'tags' && trimmed.startsWith('-')) {
                const t = trimmed.replace(/^-\s*/, '').trim().replace(/^["']|["']$/g, '');
                if (t) tagsList.push(t);
            }
            if (section === 'sources') {
                const m = trimmed.match(/^(?:-\s*(?:\{\s*)?)?(?:resource|uri):\s*([^,}]+)$/);
                if (m) {
                    const uri = m[1].trim().replace(/^["']|["']$/g, '');
                    if (uri) sourcesList.push(uri);
                }
            }
            if (section === 'generated' && !trimmed.startsWith('generated:')) {
                const m = trimmed.match(/\bat:\s*(?:"([^"]*)"|'([^']*)'|([^"',}\s]+))/);
                if (m) generatedAt = m[1] ?? m[2] ?? m[3];
            }
            if (section === 'verified' && !trimmed.startsWith('verified:')) {
                if (trimmed.startsWith('-') || !currentVerified) {
                    currentVerified = { by: '', at: null };
                    verifiedEntries.push(currentVerified);
                }
                const byM = trimmed.match(/\bby:\s*(?:"([^"]*)"|'([^']*)'|([^"',}\s]+))/);
                if (byM) currentVerified.by = byM[1] ?? byM[2] ?? byM[3];
                const atM = trimmed.match(/\bat:\s*(?:"([^"]*)"|'([^']*)'|([^"',}\s]+))/);
                if (atM) currentVerified.at = atM[1] ?? atM[2] ?? atM[3];
            }

            const isIndented = /^\s/.test(line);
            const sep = line.indexOf(':');
            if (!isIndented && sep === -1 && !trimmed.startsWith('-')) {
                diagnostics.push({
                    severity: 'error',
                    line: lineNum,
                    message: `malformed YAML frontmatter line (missing ':' key/value separator)`,
                    hint: `Use 'key: value' syntax on line ${lineNum} or indent continuation lines.`,
                });
            } else if (!isIndented && sep > 0 && !trimmed.startsWith('-')) {
                const key = line.substring(0, sep).trim();
                let val = line.substring(sep + 1).trim();
                if (val.startsWith('[') && val.endsWith(']')) {
                    val = val.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
                } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                    val = val.slice(1, -1);
                }
                if (!fm[key] && val !== '') fm[key] = val;
            }
        });

        if (tagsList.length > 0 && !Array.isArray(fm.tags)) fm.tags = tagsList;

        if (!fm.type) {
            diagnostics.push({
                severity: 'error',
                line: 2,
                field: 'type',
                message: "missing or empty 'type' field in frontmatter (concept skipped in OKF v0.3)",
                hint: 'Add a non-empty \'type\' field, e.g. type: "Metric".',
            });
        }
        if (!fm.title) {
            diagnostics.push({
                severity: 'warning',
                line: 2,
                field: 'title',
                message: "missing recommended 'title' field",
                hint: 'Add a human-readable title in frontmatter.',
            });
        }
        if (!fm.description) {
            diagnostics.push({
                severity: 'warning',
                line: 2,
                field: 'description',
                message: "missing recommended 'description' field",
                hint: 'Add a concise description summarizing the concept.',
            });
        }

        const lowerType = String(fm.type || '').toLowerCase();
        const folder = lowerType.includes('table') ? 'tables'
            : lowerType.includes('metric') ? 'metrics'
            : lowerType.includes('api') ? 'apis'
            : lowerType.includes('playbook') || lowerType.includes('runbook') ? 'playbooks'
            : lowerType.includes('attested') || lowerType.includes('attestation') ? 'attestations'
            : 'concepts';
        const slug = String(fm.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'untitled';
        const conceptId = `${folder}/${slug}`;

        const trust = evaluateTrust(verifiedEntries, generatedAt);

        const links = [];
        const linkRe = /\[([^\]]+)\]\(([^)]+)\)/g;
        let lm;
        while ((lm = linkRe.exec(bodyRaw)) !== null) {
            const target = lm[2].trim();
            if (!target.startsWith('http://') && !target.startsWith('https://') && !target.startsWith('#') && !links.includes(target)) {
                links.push(target);
            }
        }

        const trimmedBody = bodyRaw.replace(/^\r?\n/, '');
        const xmlOut = fm.type ? buildFallbackXML(conceptId, fm, fmRaw, trimmedBody) : '';
        const mdOut = fm.type ? buildFallbackMarkdown(conceptId, fm, fmRaw, trimmedBody) : '';

        return {
            ok: !diagnostics.some(d => d.severity === 'error'),
            engine: 'heuristic',
            encoding: encoding || 'heuristic',
            conceptId,
            version: `v${String(fm.okf_version || '0.3').replace(/^v/i, '')}`,
            type: fm.type || '',
            title: fm.title || '',
            description: fm.description || '',
            status: fm.status || 'stable',
            supersededBy: fm.superseded_by || '',
            staleAfter: fm.stale_after || '',
            isStale: false,
            trustTier: trust.trustTier,
            currentVerifiers: trust.currentEntries.map(e => e.by),
            hasOutdatedVerification: trust.hasOutdatedVerifications,
            invalidGeneratedAt: trust.invalidGeneratedAt,
            trustDisplayText: trust.displayText,
            resource: fm.resource || '',
            tags: Array.isArray(fm.tags) ? fm.tags : (fm.tags ? [fm.tags] : []),
            sources: sourcesList,
            graphLinks: links,
            body: trimmedBody,
            hasFrontmatter: true,
            tokens: {
                frontmatter: heuristicTokens(fmRaw),
                body: heuristicTokens(bodyRaw),
                rawTotal: heuristicTokens(content),
                xmlTotal: heuristicTokens(xmlOut),
                markdownTotal: heuristicTokens(mdOut),
                maxTokens: DEFAULT_MAX_TOKENS,
                encoding: 'heuristic',
            },
            formats: {
                xml: xmlOut,
                markdown: mdOut,
            },
            diagnostics,
        };
    }

    function renderTokenMonitor(res) {
        if (!res || !res.tokens) return;
        const maxTok = res.tokens.maxTokens || DEFAULT_MAX_TOKENS;
        const fmTok = res.tokens.frontmatter || 0;
        const bodyTok = res.tokens.body || 0;

        let activeTotal = res.tokens.rawTotal || (fmTok + bodyTok);
        if (state.activeView === 'xml' && res.tokens.xmlTotal > 0) {
            activeTotal = res.tokens.xmlTotal;
        } else if (state.activeView === 'markdown' && res.tokens.markdownTotal > 0) {
            activeTotal = res.tokens.markdownTotal;
        }

        const pct = Math.min((activeTotal / maxTok) * 100, 100);
        const fmPct = Math.min((fmTok / maxTok) * 100, 100);
        const bodyPct = Math.min((bodyTok / maxTok) * 100, Math.max(0, 100 - fmPct));

        const prefix = res.engine === 'heuristic' ? '~' : '';
        if (tokFmEl) tokFmEl.textContent = `${prefix}${fmTok.toLocaleString()} tok`;
        if (tokBodyEl) tokBodyEl.textContent = `${prefix}${bodyTok.toLocaleString()} tok`;
        if (tokTotalEl) {
            tokTotalEl.textContent = `${prefix}${activeTotal.toLocaleString()} / ${maxTok.toLocaleString()} tokens (${pct.toFixed(1)}%)`;
        }
        if (tokProgressbar) {
            tokProgressbar.setAttribute('aria-valuemax', String(maxTok));
            tokProgressbar.setAttribute('aria-valuenow', String(activeTotal));
        }
        if (tokBarFm) {
            tokBarFm.style.width = `${fmPct.toFixed(2)}%`;
            tokBarFm.title = `Frontmatter: ${prefix}${fmTok} tok`;
        }
        if (tokBarBody) {
            tokBarBody.style.width = `${bodyPct.toFixed(2)}%`;
            tokBarBody.title = `Body: ${prefix}${bodyTok} tok`;
        }
        if (tokenCharCountEl && playgroundTextarea) {
            const rawTok = res.tokens.rawTotal || (fmTok + bodyTok);
            const chars = playgroundTextarea.value.length;
            tokenCharCountEl.textContent = `${prefix}${rawTok.toLocaleString()} tokens · ${chars.toLocaleString()} chars`;
        }
        if (editorEncodingBadgeEl) {
            const encName = (res.tokens && res.tokens.encoding) || (res.engine === 'heuristic' ? 'heuristic' : state.encoding);
            editorEncodingBadgeEl.textContent = encName;
        }
    }

    function renderDiagnostics(diagnostics) {
        if (!diagnosticsBanner) return;
        if (!diagnostics || diagnostics.length === 0) {
            diagnosticsBanner.hidden = true;
            diagnosticsBanner.innerHTML = '';
            diagnosticsBanner.classList.remove('has-error', 'has-warning');
            return;
        }

        const hasError = diagnostics.some(d => d.severity === 'error');
        diagnosticsBanner.classList.remove('has-error', 'has-warning');
        diagnosticsBanner.classList.add(hasError ? 'has-error' : 'has-warning');
        diagnosticsBanner.hidden = false;
        diagnosticsBanner.innerHTML = '';

        diagnostics.forEach(d => {
            const item = document.createElement('div');
            item.className = 'diagnostic-item';

            const header = document.createElement('div');
            header.className = 'diagnostic-header';

            const loc = document.createElement('span');
            loc.className = `diagnostic-loc ${d.severity === 'error' ? 'diagnostic-loc-error' : 'diagnostic-loc-warning'}`;
            loc.textContent = d.line ? `Line ${d.line} · ${d.severity.toUpperCase()}` : d.severity.toUpperCase();
            header.appendChild(loc);

            const msg = document.createElement('span');
            msg.className = 'diagnostic-msg';
            msg.textContent = d.message;
            header.appendChild(msg);

            item.appendChild(header);

            if (d.hint) {
                const hint = document.createElement('div');
                hint.className = 'diagnostic-hint';
                hint.textContent = `Fix: ${d.hint}`;
                item.appendChild(hint);
            }

            diagnosticsBanner.appendChild(item);
        });
    }

    function renderSummaryContent(res) {
        if (outId) outId.textContent = res.conceptId || 'concepts/untitled';
        if (outVersion) outVersion.textContent = res.version || 'v0.3';
        if (outType) outType.textContent = res.type || '—';
        if (outTitle) outTitle.textContent = res.title || '(Untitled)';
        if (outDesc) outDesc.textContent = res.description || '(No description)';

        if (outStatus) {
            const st = res.status || 'stable';
            outStatus.textContent = (st === 'deprecated' && res.supersededBy)
                ? `deprecated → ${res.supersededBy}`
                : st;
            outStatus.className = 'status-pill';
            if (st === 'deprecated') {
                outStatus.classList.add('status-warning');
            } else if (st === 'draft') {
                outStatus.classList.add('status-warning');
            } else {
                outStatus.classList.add('status-success');
            }
        }

        if (outStale) {
            outStale.textContent = res.staleAfter
                ? (res.isStale ? `${res.staleAfter} (stale)` : res.staleAfter)
                : 'None';
        }

        if (outVerified) {
            if (res.trustDisplayText) {
                outVerified.textContent = res.trustDisplayText;
            } else {
                let verText = res.trustTier || 'unverified';
                if (res.currentVerifiers && res.currentVerifiers.length > 0) {
                    verText += ` (${res.currentVerifiers.join(', ')})`;
                } else if (res.invalidGeneratedAt) {
                    verText += ' (invalid generated.at timestamp)';
                } else if (res.hasOutdatedVerification) {
                    verText += ' (outdated: verified.at < generated.at)';
                }
                outVerified.textContent = verText;
            }
        }

        if (outResource) outResource.textContent = res.resource || 'None';

        if (outTags) {
            outTags.innerHTML = '';
            const tags = res.tags || [];
            if (tags.length > 0) {
                tags.forEach(tag => {
                    const pill = document.createElement('span');
                    pill.className = 'tag-pill';
                    pill.textContent = tag;
                    outTags.appendChild(pill);
                });
            } else {
                outTags.innerHTML = '<span class="text-muted">None</span>';
            }
        }

        if (outSources) {
            outSources.innerHTML = '';
            const sources = res.sources || [];
            if (sources.length > 0) {
                sources.forEach(src => {
                    const pill = document.createElement('span');
                    pill.className = 'link-pill';
                    pill.textContent = src.replace(/^https?:\/\//, '');
                    outSources.appendChild(pill);
                });
            } else {
                outSources.innerHTML = '<span class="text-muted">None</span>';
            }
        }

        if (outLinks) {
            outLinks.innerHTML = '';
            const links = res.graphLinks || [];
            if (links.length > 0) {
                links.forEach(link => {
                    const pill = document.createElement('span');
                    pill.className = 'link-pill';
                    pill.textContent = link;
                    outLinks.appendChild(pill);
                });
            } else {
                outLinks.innerHTML = '<span class="text-muted">None</span>';
            }
        }

        if (outBody) outBody.textContent = res.body || '';
        if (outXml) outXml.textContent = (res.formats && res.formats.xml) || '';
        if (outMarkdown) outMarkdown.textContent = (res.formats && res.formats.markdown) || '';
    }

    function applyParseResult(res) {
        state.latestResult = res;
        const diagnostics = res.diagnostics || [];
        const errors = diagnostics.filter(d => d.severity === 'error');
        const warnings = diagnostics.filter(d => d.severity === 'warning');

        renderTokenMonitor(res);
        renderDiagnostics(diagnostics);

        if (res.ok) {
            state.lastValidResult = res;
            renderSummaryContent(res);
            if (parsedOutputContainer) parsedOutputContainer.classList.remove('is-stale-preview');
            if (warnings.length > 0) {
                setParserStatus('warning', `${warnings.length} warning${warnings.length > 1 ? 's' : ''}`);
            } else {
                setParserStatus('success', `Valid OKF ${res.version || 'v0.3'}`);
            }
        } else {
            const firstErr = errors[0];
            const errLabel = firstErr && firstErr.line
                ? `Error on line ${firstErr.line}`
                : 'Parse error';
            setParserStatus('error', errLabel);
            // Keep the last valid preview visible and dimmed below the inline diagnostics banner.
            if (parsedOutputContainer && state.lastValidResult) {
                parsedOutputContainer.classList.add('is-stale-preview');
            }
        }
    }

    function switchPreviewView(viewName) {
        state.activeView = viewName;
        formatTabs.forEach(tab => {
            const isActive = tab.getAttribute('data-view') === viewName;
            tab.classList.toggle('active', isActive);
            tab.setAttribute('aria-selected', String(isActive));
        });
        if (viewSummary) viewSummary.hidden = viewName !== 'summary';
        if (viewXml) viewXml.hidden = viewName !== 'xml';
        if (viewMarkdown) viewMarkdown.hidden = viewName !== 'markdown';

        if (state.latestResult) {
            renderTokenMonitor(state.latestResult);
        }
    }

    function fallbackToHeuristic(reason, options = {}) {
        const retryable = Boolean(options && options.retryable);
        if (state.workerInitTimer) {
            clearTimeout(state.workerInitTimer);
            state.workerInitTimer = null;
        }
        state.pendingTimers.forEach(t => clearTimeout(t));
        state.pendingTimers.clear();
        if (state.worker) {
            try {
                state.worker.terminate();
            } catch (_) {
                // ignore
            }
            state.worker = null;
        }
        state.workerReady = false;
        state.wasmCanRetry = retryable;
        setEngineStatus('fallback', retryable ? 'Heuristic Fallback · Retry WASM' : 'Heuristic Fallback');
        if (reason) {
            console.warn('[OKF Playground] Falling back to heuristic mode:', reason);
        }
        if (playgroundTextarea) {
            applyParseResult(parseHeuristic(playgroundTextarea.value, 'heuristic'));
        }
    }

    function ensureWasmWorker() {
        if ((state.engineMode === 'fallback' && !state.wasmCanRetry) || state.worker || !playgroundTextarea) return;
        if (playgroundObserver) {
            playgroundObserver.disconnect();
            playgroundObserver = null;
        }
        if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
            fallbackToHeuristic('Web Worker or WebAssembly unavailable', { retryable: false });
            return;
        }

        state.wasmCanRetry = false;
        setEngineStatus('loading', 'Loading WASM...');
        try {
            const worker = new Worker('./playground-worker.js');
            state.worker = worker;

            state.workerInitTimer = setTimeout(() => {
                if (!state.workerReady) {
                    fallbackToHeuristic(`WASM worker initialization exceeded ${WASM_INIT_TIMEOUT_MS}ms timeout`, { retryable: true });
                }
            }, WASM_INIT_TIMEOUT_MS);

            worker.addEventListener('message', (event) => {
                const msg = event.data || {};
                if (msg.type === 'ready') {
                    if (state.workerInitTimer) {
                        clearTimeout(state.workerInitTimer);
                        state.workerInitTimer = null;
                    }
                    state.workerReady = true;
                    state.wasmCanRetry = false;
                    setEngineStatus('wasm', 'WASM Engine');
                    scheduleParse(true);
                } else if (msg.type === 'result') {
                    const timer = state.pendingTimers.get(msg.id);
                    if (timer) {
                        clearTimeout(timer);
                        state.pendingTimers.delete(msg.id);
                    }
                    if (msg.id === state.pendingReqId && msg.data) {
                        applyParseResult(msg.data);
                    }
                } else if (msg.type === 'init-error' || msg.type === 'fatal') {
                    fallbackToHeuristic(msg.error || 'WASM initialization failed', { retryable: msg.type === 'init-error' });
                } else if (msg.type === 'parse-error') {
                    const timer = state.pendingTimers.get(msg.id);
                    if (timer) {
                        clearTimeout(timer);
                        state.pendingTimers.delete(msg.id);
                    }
                    fallbackToHeuristic(msg.error || 'WASM parse error', { retryable: true });
                }
            });

            worker.addEventListener('error', (err) => {
                fallbackToHeuristic(err && err.message ? err.message : 'Worker error', { retryable: true });
            });

            worker.postMessage({
                type: 'init',
                wasmUrl: `./wasm/okf-playground.wasm?v=${WASM_ASSET_VERSION}`,
                execUrl: `./wasm/wasm_exec.js?v=${WASM_ASSET_VERSION}`,
            });
        } catch (err) {
            fallbackToHeuristic(err && err.message ? err.message : String(err), { retryable: true });
        }
    }

    function runParseNow() {
        if (!playgroundTextarea) return;
        const content = playgroundTextarea.value;
        const encoding = state.encoding || 'o200k_base';

        if (state.worker && state.workerReady) {
            const reqId = ++state.pendingReqId;
            const timer = setTimeout(() => {
                if (state.pendingTimers.has(reqId)) {
                    state.pendingTimers.delete(reqId);
                    fallbackToHeuristic(`WASM parse timed out after ${WASM_PARSE_TIMEOUT_MS}ms`, { retryable: true });
                }
            }, WASM_PARSE_TIMEOUT_MS);
            state.pendingTimers.set(reqId, timer);

            state.worker.postMessage({
                type: 'parse',
                id: reqId,
                payload: {
                    content,
                    encoding,
                    maxTokens: DEFAULT_MAX_TOKENS,
                },
            });
            return;
        }

        // Immediate lightweight heuristic parse while WASM initializes or in fallback mode.
        applyParseResult(parseHeuristic(content, encoding));
    }

    function scheduleParse(immediate = false) {
        if (state.debounceTimer) {
            clearTimeout(state.debounceTimer);
            state.debounceTimer = null;
        }
        if (immediate) {
            runParseNow();
            return;
        }
        state.debounceTimer = setTimeout(runParseNow, 80);
    }

    function flashButtonFeedback(btn, tempText, duration = 1800) {
        if (!btn) return;
        const original = btn.dataset.origLabel || btn.textContent;
        btn.dataset.origLabel = original;
        btn.textContent = tempText;
        btn.classList.add('is-copied');
        setTimeout(() => {
            btn.textContent = original;
            btn.classList.remove('is-copied');
        }, duration);
    }

    function getActiveExportPayload() {
        const res = state.lastValidResult || state.latestResult;
        const conceptId = (res && res.conceptId) ? res.conceptId : 'concepts/untitled';
        const slug = conceptId.split('/').pop() || 'concept';

        if (state.activeView === 'xml') {
            return {
                text: (res && res.formats && res.formats.xml) || '',
                filename: `${slug}.xml`,
                mime: 'application/xml;charset=utf-8',
                cliFormat: 'xml',
                conceptId,
            };
        }
        if (state.activeView === 'markdown') {
            return {
                text: (res && res.formats && res.formats.markdown) || '',
                filename: `${slug}-assembled.md`,
                mime: 'text/markdown;charset=utf-8',
                cliFormat: 'markdown',
                conceptId,
            };
        }
        return {
            text: playgroundTextarea ? playgroundTextarea.value : '',
            filename: `${slug}.md`,
            mime: 'text/markdown;charset=utf-8',
            cliFormat: 'xml',
            conceptId,
        };
    }

    function bytesToBase64Url(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64UrlToBytes(encoded) {
        const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const binary = atob(b64 + pad);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    async function encodeSharePayload(obj) {
        const rawBytes = new TextEncoder().encode(JSON.stringify(obj));
        if (typeof CompressionStream !== 'undefined') {
            try {
                const cs = new CompressionStream('deflate-raw');
                const writer = cs.writable.getWriter();
                writer.write(rawBytes);
                writer.close();
                const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
                if (compressed.length < rawBytes.length) {
                    return { encoded: `z:${bytesToBase64Url(compressed)}`, byteLength: compressed.length };
                }
            } catch (_) {
                // Fall back to uncompressed UTF-8 base64url
            }
        }
        return { encoded: bytesToBase64Url(rawBytes), byteLength: rawBytes.length };
    }

    async function decodeSharePayload(encoded) {
        if (encoded.startsWith('z:')) {
            if (typeof DecompressionStream === 'undefined') {
                throw new Error('DecompressionStream unavailable');
            }
            const compressed = base64UrlToBytes(encoded.slice(2));
            const ds = new DecompressionStream('deflate-raw');
            const writer = ds.writable.getWriter();
            writer.write(compressed);
            writer.close();
            const decompressed = new Uint8Array(await new Response(ds.readable).arrayBuffer());
            return JSON.parse(new TextDecoder().decode(decompressed));
        }
        const raw = encoded.startsWith('u:') ? encoded.slice(2) : encoded;
        return JSON.parse(new TextDecoder().decode(base64UrlToBytes(raw)));
    }

    async function restoreFromUrlHash() {
        if (!playgroundTextarea) return false;
        const hash = window.location.hash || '';
        if (!hash.startsWith('#playground=')) return false;
        const encoded = hash.slice('#playground='.length);
        if (!encoded || encoded.length > MAX_SHARE_HASH_BYTES * 2) return false;
        try {
            const payload = await decodeSharePayload(encoded);
            if (payload && typeof payload.c === 'string') {
                if (payload.t) {
                    const tplKey = payload.t === 'attested' ? 'attested_computation' : payload.t;
                    setActiveTemplateTab(tplKey);
                }
                playgroundTextarea.value = payload.c;
                if (payload.e && encodingSelect && ['o200k_base', 'cl100k_base', 'heuristic'].includes(payload.e)) {
                    encodingSelect.value = payload.e;
                    state.encoding = payload.e;
                }
                if (payload.v && ['summary', 'xml', 'markdown'].includes(payload.v)) {
                    switchPreviewView(payload.v);
                }
                return true;
            }
        } catch (err) {
            console.warn('[OKF Playground] Failed to decode shared URL hash:', err);
        }
        return false;
    }

    if (playgroundTextarea) {
        // Wire segmented format switcher with keyboard arrow nav.
        enableTablistKeyboardNav(formatTabs);
        formatTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                ensureWasmWorker();
                switchPreviewView(tab.getAttribute('data-view') || 'summary');
            });
        });

        // Wire starter template tabs & reset.
        enableTablistKeyboardNav(templateTabs);
        templateTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                ensureWasmWorker();
                const key = tab.getAttribute('data-template');
                if (key && typeof PLAYGROUND_TEMPLATES[key] === 'string') {
                    setActiveTemplateTab(key);
                    playgroundTextarea.value = PLAYGROUND_TEMPLATES[key];
                    scheduleParse(true);
                }
            });
        });

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                ensureWasmWorker();
                const key = state.activeTemplate || 'metric';
                const tpl = PLAYGROUND_TEMPLATES[key] || PLAYGROUND_TEMPLATES.metric;
                playgroundTextarea.value = tpl;
                scheduleParse(true);
            });
        }

        // Wire encoding selector.
        if (encodingSelect) {
            encodingSelect.addEventListener('change', () => {
                ensureWasmWorker();
                state.encoding = encodingSelect.value;
                scheduleParse(true);
            });
        }

        // Wire Copy, Download, Share URL, Copy CLI actions.
        if (copyOutputBtn) {
            copyOutputBtn.addEventListener('click', () => {
                const { text } = getActiveExportPayload();
                navigator.clipboard.writeText(text)
                    .then(() => flashButtonFeedback(copyOutputBtn, 'Copied!'))
                    .catch(err => console.error('Failed to copy output:', err));
            });
        }

        if (downloadOutputBtn) {
            downloadOutputBtn.addEventListener('click', () => {
                const { text, filename, mime } = getActiveExportPayload();
                const blob = new Blob([text], { type: mime });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                flashButtonFeedback(downloadOutputBtn, 'Saved!');
            });
        }

        if (shareUrlBtn) {
            shareUrlBtn.addEventListener('click', async () => {
                try {
                    const { encoded, byteLength } = await encodeSharePayload({
                        t: state.activeTemplate,
                        c: playgroundTextarea.value,
                        e: state.encoding,
                        v: state.activeView,
                    });
                    const hashStr = `#playground=${encoded}`;
                    if (byteLength > MAX_SHARE_HASH_BYTES || utf8ByteLength(hashStr) > MAX_SHARE_HASH_BYTES) {
                        flashButtonFeedback(shareUrlBtn, 'Too large (>8 KB)', 2400);
                        showActionFeedback('Cannot generate share URL: compressed playground payload exceeds the 8 KB limit.', 'error', 5000);
                        return;
                    }
                    const shareUrl = `${window.location.origin}${window.location.pathname}${hashStr}`;
                    window.history.replaceState(null, '', hashStr);
                    navigator.clipboard.writeText(shareUrl)
                        .then(() => flashButtonFeedback(shareUrlBtn, 'Link Copied!'))
                        .catch(() => flashButtonFeedback(shareUrlBtn, 'Hash Updated!'));
                } catch (err) {
                    console.error('Failed to create share URL:', err);
                    showActionFeedback('Failed to encode shareable URL.', 'error', 4000);
                }
            });
        }

        if (copyCliBtn) {
            copyCliBtn.addEventListener('click', () => {
                const { conceptId, cliFormat } = getActiveExportPayload();
                const enc = state.encoding || 'o200k_base';
                const cmd = `okf assemble ${conceptId} --format ${cliFormat} --token-encoding ${enc} --monitor`;
                navigator.clipboard.writeText(cmd)
                    .then(() => flashButtonFeedback(copyCliBtn, 'CLI Copied!'))
                    .catch(err => console.error('Failed to copy CLI command:', err));
            });
        }

        if (engineStatusPill) {
            const retryWasm = () => {
                if (state.engineMode === 'fallback' && state.wasmCanRetry) {
                    ensureWasmWorker();
                }
            };
            engineStatusPill.addEventListener('click', retryWasm);
            engineStatusPill.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    retryWasm();
                }
            });
        }

        // Wire editor input & focus (lazy-loads WASM on interaction).
        playgroundTextarea.addEventListener('focus', ensureWasmWorker);
        playgroundTextarea.addEventListener('input', () => {
            ensureWasmWorker();
            scheduleParse(false);
        });

        function shouldAutoLoadWasmForHash() {
            const hash = window.location.hash || '';
            return hash === '#playground' || hash.startsWith('#playground=');
        }

        window.addEventListener('hashchange', () => {
            const hash = window.location.hash || '';
            if (hash.startsWith('#playground=')) {
                restoreFromUrlHash().then((restored) => {
                    if (restored) {
                        scheduleParse(true);
                    }
                    ensureWasmWorker();
                });
            } else if (hash === '#playground') {
                ensureWasmWorker();
            }
        });

        // Restore shared permalink if present, then run initial parse.
        restoreFromUrlHash().then((restoredFromHash) => {
            // Initial instant heuristic render so first paint has zero WASM blocking.
            runParseNow();

            // Auto-load WASM when visiting #playground, restoring a #playground= permalink, or scrolling near #playground.
            if (restoredFromHash || shouldAutoLoadWasmForHash()) {
                ensureWasmWorker();
            } else if (playgroundSection && 'IntersectionObserver' in window) {
                playgroundObserver = new IntersectionObserver((entries) => {
                    if (entries.some(entry => entry.isIntersecting)) {
                        if (playgroundObserver) {
                            playgroundObserver.disconnect();
                            playgroundObserver = null;
                        }
                        ensureWasmWorker();
                    }
                }, { rootMargin: '250px 0px' });
                playgroundObserver.observe(playgroundSection);
            }
        });
    }

    // 7. COMMAND-PALETTE SEARCH MODAL (Cmd+K / Ctrl+K)
    const searchModal = document.getElementById('search-modal');
    const searchInput = document.getElementById('search-modal-input');
    const searchResultsEl = document.getElementById('search-results');
    const searchEmptyEl = document.getElementById('search-empty');
    const searchClearBtn = document.getElementById('search-clear-btn');
    const searchEscBtn = document.getElementById('search-esc-btn');
    const searchResultCount = document.getElementById('search-result-count');
    const openSearchBtns = [
        document.getElementById('open-search-btn'),
        document.getElementById('mobile-search-btn')
    ].filter(Boolean);

    // Show OS-appropriate shortcut hint
    const isMac = /Mac|iPhone|iPod|iPad/i.test(navigator.platform || navigator.userAgent || '');
    document.querySelectorAll('[data-search-kbd]').forEach(kbd => {
        kbd.textContent = isMac ? '⌘K' : 'Ctrl K';
    });

    if (searchModal && searchInput && searchResultsEl) {
        let searchIndex = null;
        let searchLoadPromise = null;
        let flatResults = [];
        let activeResultIdx = 0;
        let lastFocusedEl = null;
        let restoreSearchFocus = true;

        function isDialogOpen(dialogEl) {
            return Boolean(dialogEl && (dialogEl.open || dialogEl.hasAttribute('open')));
        }

        function syncBodyScrollLock() {
            const drawerEl = document.getElementById('mobile-drawer');
            if (isDialogOpen(searchModal) || isDialogOpen(drawerEl)) {
                document.body.style.overflow = 'hidden';
            } else {
                document.body.style.overflow = '';
            }
        }

        async function ensureSearchIndex() {
            if (searchIndex) return searchIndex;
            if (!searchLoadPromise) {
                searchLoadPromise = fetch('/search-index.json')
                    .then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    })
                    .then(data => {
                        searchIndex = Array.isArray(data) ? data : [];
                        return searchIndex;
                    })
                    .catch(err => {
                        console.error('Failed to load search index:', err);
                        searchLoadPromise = null;
                        return [];
                    });
            }
            return searchLoadPromise;
        }

        function scoreItem(item, query) {
            if (!query) {
                if (item.type === 'cli') {
                    const featured = ['assemble', 'harvest', 'inspect', 'lint', 'mcp'];
                    const idx = featured.indexOf(item.command);
                    return idx >= 0 ? 500 - idx * 10 : 100;
                }
                if (item.type === 'guide') return 80;
                return 40;
            }

            const q = query.toLowerCase().trim();
            const tokens = q.split(/\s+/).filter(Boolean);
            const cmd = (item.command || '').toLowerCase();
            const aliases = (item.aliases || []).map(a => a.toLowerCase());
            const title = (item.title || '').toLowerCase();
            const summary = (item.summary || '').toLowerCase();
            const flags = (item.flags || []).map(f => f.toLowerCase());
            const headings = (item.headings || []).map(h => h.toLowerCase());

            const haystack = [cmd, ...aliases, title, summary, ...flags, ...headings].join(' ');
            for (const tok of tokens) {
                if (!haystack.includes(tok)) return 0;
            }

            let score = 0;
            const normalizedQ = q.replace(/^okf\s+/, '');
            if (cmd && (cmd === normalizedQ || `okf ${cmd}` === q)) score += 1000;
            else if (aliases.includes(normalizedQ)) score += 900;
            else if (cmd && cmd.startsWith(normalizedQ)) score += 600;

            for (const f of flags) {
                const flagParts = f.split(/\s+/);
                if (flagParts.includes(q) || flagParts.includes(`--${q.replace(/^-+/, '')}`)) {
                    score += 550;
                    break;
                }
                if (f.includes(q)) {
                    score += 350;
                    break;
                }
            }

            if (title.includes(q)) score += 250;
            if (headings.some(h => h.includes(q))) score += 150;
            if (summary.includes(q)) score += 100;

            for (const tok of tokens) {
                if (cmd === tok) score += 200;
                else if (cmd && cmd.includes(tok)) score += 90;
                if (flags.some(f => f.includes(tok))) score += 120;
                if (title.includes(tok)) score += 60;
                if (summary.includes(tok)) score += 30;
            }

            return score;
        }

        function iconSvgForType(type) {
            if (type === 'cli') {
                return '<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>';
            }
            if (type === 'guide') {
                return '<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>';
            }
            return '<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"></line><line x1="4" y1="15" x2="20" y2="15"></line><line x1="10" y1="3" x2="8" y2="21"></line><line x1="16" y1="3" x2="14" y2="21"></line></svg>';
        }

        function updateActiveRow() {
            const links = searchResultsEl.querySelectorAll('.search-result-item');
            let activeOptionId = '';
            links.forEach((el, idx) => {
                const isActive = idx === activeResultIdx;
                el.classList.toggle('active', isActive);
                el.setAttribute('aria-selected', isActive ? 'true' : 'false');
                if (isActive) {
                    activeOptionId = el.id;
                    el.scrollIntoView({ block: 'nearest' });
                }
            });
            if (activeOptionId) {
                searchInput.setAttribute('aria-activedescendant', activeOptionId);
            } else {
                searchInput.removeAttribute('aria-activedescendant');
            }
        }

        function renderSearchResults(query) {
            const q = query.trim();
            if (searchClearBtn) searchClearBtn.hidden = q.length === 0;

            if (!searchIndex) {
                searchResultsEl.innerHTML = '';
                searchResultsEl.hidden = true;
                searchInput.setAttribute('aria-expanded', 'false');
                searchInput.removeAttribute('aria-activedescendant');
                if (searchEmptyEl) {
                    searchEmptyEl.textContent = 'Loading search index...';
                    searchEmptyEl.hidden = false;
                }
                if (searchResultCount) searchResultCount.textContent = '';
                return;
            }

            const scored = searchIndex
                .map(item => ({ item, score: scoreItem(item, q) }))
                .filter(entry => entry.score > 0)
                .sort((a, b) => b.score - a.score);

            const groupOrder = ['CLI Commands', 'Guides', 'Sections'];
            const grouped = new Map();
            groupOrder.forEach(g => grouped.set(g, []));

            const limitPerGroup = q ? 8 : 5;
            for (const { item } of scored) {
                const groupName = item.group || 'Guides';
                if (!grouped.has(groupName)) grouped.set(groupName, []);
                const arr = grouped.get(groupName);
                if (arr.length < limitPerGroup) arr.push(item);
            }

            flatResults = [];
            searchResultsEl.innerHTML = '';

            let groupIdx = 0;
            for (const [groupName, items] of grouped.entries()) {
                if (!items.length) continue;
                const groupId = `search-group-${groupIdx++}`;
                const groupEl = document.createElement('div');
                groupEl.className = 'search-group';
                groupEl.setAttribute('role', 'group');
                groupEl.setAttribute('aria-labelledby', groupId);

                const heading = document.createElement('div');
                heading.className = 'search-group-title';
                heading.id = groupId;
                heading.setAttribute('role', 'presentation');
                heading.textContent = groupName;
                groupEl.appendChild(heading);

                items.forEach(item => {
                    const globalIdx = flatResults.length;
                    flatResults.push(item);

                    const link = document.createElement('a');
                    link.href = item.url;
                    link.className = 'search-result-item';
                    link.id = `search-option-${globalIdx}`;
                    link.setAttribute('role', 'option');
                    link.setAttribute('tabindex', '-1');
                    link.setAttribute('aria-selected', 'false');
                    link.setAttribute('data-result-index', String(globalIdx));

                    const left = document.createElement('div');
                    left.className = 'search-result-left';

                    const icon = document.createElement('div');
                    icon.className = 'search-result-icon';
                    icon.innerHTML = iconSvgForType(item.type);

                    const text = document.createElement('div');
                    text.className = 'search-result-text';

                    const titleEl = document.createElement('div');
                    titleEl.className = item.type === 'cli' ? 'search-result-title is-mono' : 'search-result-title';
                    titleEl.textContent = item.title;

                    const summaryEl = document.createElement('div');
                    summaryEl.className = 'search-result-summary';
                    summaryEl.textContent = item.summary;

                    text.appendChild(titleEl);
                    text.appendChild(summaryEl);
                    left.appendChild(icon);
                    left.appendChild(text);
                    link.appendChild(left);

                    if (item.badge) {
                        const badge = document.createElement('span');
                        badge.className = 'search-result-badge';
                        badge.textContent = item.badge;
                        link.appendChild(badge);
                    }

                    link.addEventListener('mouseenter', () => {
                        activeResultIdx = globalIdx;
                        updateActiveRow();
                    });
                    link.addEventListener('click', () => {
                        closeSearchModal(false);
                    });

                    groupEl.appendChild(link);
                });

                searchResultsEl.appendChild(groupEl);
            }

            if (flatResults.length === 0) {
                searchResultsEl.innerHTML = '';
                searchResultsEl.hidden = true;
                searchInput.setAttribute('aria-expanded', 'false');
                searchInput.removeAttribute('aria-activedescendant');
                if (searchEmptyEl) {
                    searchEmptyEl.textContent = `No matching commands, flags, or guides for "${q}".`;
                    searchEmptyEl.hidden = false;
                }
                if (searchResultCount) searchResultCount.textContent = '0 results';
            } else {
                if (searchEmptyEl) {
                    searchEmptyEl.textContent = '';
                    searchEmptyEl.hidden = true;
                }
                searchResultsEl.hidden = false;
                searchInput.setAttribute('aria-expanded', 'true');
                activeResultIdx = 0;
                updateActiveRow();
                if (searchResultCount) {
                    searchResultCount.textContent = `${flatResults.length} ${flatResults.length === 1 ? 'result' : 'results'}`;
                }
            }
        }

        function handleSearchCloseCleanup() {
            syncBodyScrollLock();
            if (restoreSearchFocus && lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
                lastFocusedEl.focus();
            }
            restoreSearchFocus = true;
        }

        async function openSearchModal() {
            if (isDialogOpen(searchModal)) {
                searchInput.focus();
                return;
            }
            lastFocusedEl = document.activeElement;
            closeMobileDrawer(false);
            restoreSearchFocus = true;
            if (typeof searchModal.showModal === 'function') {
                searchModal.showModal();
            } else {
                searchModal.setAttribute('open', '');
            }
            syncBodyScrollLock();
            searchInput.focus();
            searchInput.select();
            renderSearchResults(searchInput.value);
            await ensureSearchIndex();
            if (isDialogOpen(searchModal)) {
                renderSearchResults(searchInput.value);
            }
        }

        function closeSearchModal(restoreFocus = true) {
            if (!isDialogOpen(searchModal)) return;
            restoreSearchFocus = restoreFocus;
            if (typeof searchModal.close === 'function') {
                searchModal.close();
            } else {
                searchModal.removeAttribute('open');
                handleSearchCloseCleanup();
            }
        }

        searchModal.addEventListener('cancel', () => {
            restoreSearchFocus = true;
        });
        searchModal.addEventListener('close', handleSearchCloseCleanup);

        openSearchBtns.forEach(btn => btn.addEventListener('click', openSearchModal));
        if (searchEscBtn) searchEscBtn.addEventListener('click', () => closeSearchModal(true));
        if (searchClearBtn) {
            searchClearBtn.addEventListener('click', () => {
                searchInput.value = '';
                renderSearchResults('');
                searchInput.focus();
            });
        }

        searchModal.addEventListener('click', (e) => {
            if (e.target === searchModal) closeSearchModal(true);
        });

        searchInput.addEventListener('input', () => {
            renderSearchResults(searchInput.value);
        });

        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flatResults.length) {
                    activeResultIdx = (activeResultIdx + 1) % flatResults.length;
                    updateActiveRow();
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flatResults.length) {
                    activeResultIdx = (activeResultIdx - 1 + flatResults.length) % flatResults.length;
                    updateActiveRow();
                }
            } else if (e.key === 'Enter') {
                if (flatResults.length && flatResults[activeResultIdx]) {
                    e.preventDefault();
                    const targetUrl = flatResults[activeResultIdx].url;
                    closeSearchModal(false);
                    window.location.href = targetUrl;
                }
            } else if (e.key === 'Escape' && typeof searchModal.showModal !== 'function') {
                e.preventDefault();
                closeSearchModal(true);
            }
        });

        document.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                if (!isDialogOpen(searchModal)) {
                    openSearchModal();
                } else {
                    closeSearchModal(true);
                }
            }
        });
    }

    // 8. MOBILE NAVIGATION DRAWER
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const mobileDrawer = document.getElementById('mobile-drawer');
    const mobileDrawerClose = document.getElementById('mobile-drawer-close');
    let restoreDrawerFocus = true;

    function isMobileDrawerOpen() {
        return Boolean(mobileDrawer && (mobileDrawer.open || mobileDrawer.hasAttribute('open')));
    }

    function handleMobileDrawerCloseCleanup() {
        const searchOpen = Boolean(searchModal && (searchModal.open || searchModal.hasAttribute('open')));
        if (!searchOpen) {
            document.body.style.overflow = '';
        }
        if (mobileMenuBtn) {
            mobileMenuBtn.setAttribute('aria-expanded', 'false');
            if (restoreDrawerFocus) mobileMenuBtn.focus();
        }
        restoreDrawerFocus = true;
    }

    function closeMobileDrawer(restoreFocus = true) {
        if (!isMobileDrawerOpen()) return;
        restoreDrawerFocus = restoreFocus;
        if (typeof mobileDrawer.close === 'function') {
            mobileDrawer.close();
        } else {
            mobileDrawer.removeAttribute('open');
            handleMobileDrawerCloseCleanup();
        }
    }

    function openMobileDrawer() {
        if (!mobileDrawer || isMobileDrawerOpen()) return;
        restoreDrawerFocus = true;
        if (typeof mobileDrawer.showModal === 'function') {
            mobileDrawer.showModal();
        } else {
            mobileDrawer.setAttribute('open', '');
        }
        document.body.style.overflow = 'hidden';
        if (mobileMenuBtn) mobileMenuBtn.setAttribute('aria-expanded', 'true');
        if (mobileDrawerClose) mobileDrawerClose.focus();
    }

    if (mobileMenuBtn && mobileDrawer) {
        mobileDrawer.addEventListener('cancel', () => {
            restoreDrawerFocus = true;
        });
        mobileDrawer.addEventListener('close', handleMobileDrawerCloseCleanup);

        mobileMenuBtn.addEventListener('click', () => {
            if (!isMobileDrawerOpen()) {
                openMobileDrawer();
            } else {
                closeMobileDrawer(true);
            }
        });

        if (mobileDrawerClose) {
            mobileDrawerClose.addEventListener('click', () => closeMobileDrawer(true));
        }

        mobileDrawer.addEventListener('click', (e) => {
            if (e.target === mobileDrawer) closeMobileDrawer(true);
        });

        mobileDrawer.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => closeMobileDrawer(false));
        });

        const desktopMediaQuery = window.matchMedia('(min-width: 769px)');
        const handleViewportChange = (e) => {
            if (e.matches && isMobileDrawerOpen()) {
                closeMobileDrawer(false);
            }
        };
        if (typeof desktopMediaQuery.addEventListener === 'function') {
            desktopMediaQuery.addEventListener('change', handleViewportChange);
        } else if (typeof desktopMediaQuery.addListener === 'function') {
            desktopMediaQuery.addListener(handleViewportChange);
        }
    }

    // Defer Firebase Analytics initialization until after interactive UI setup completes;
    // degrades gracefully outside Firebase Hosting or when blocked by privacy extensions.
    async function initFirebaseAnalytics() {
        try {
            const res = await fetch('/__/firebase/init.json');
            if (!res.ok) return;
            const firebaseConfig = await res.json();
            const [{ initializeApp }, { getAnalytics }] = await Promise.all([
                import('https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js'),
                import('https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js'),
            ]);
            const app = initializeApp(firebaseConfig);
            getAnalytics(app);
        } catch (_) {
            // Running outside Firebase Hosting (e.g., local static server) or blocked by privacy extensions
        }
    }

    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(() => {
            void initFirebaseAnalytics();
        }, { timeout: 2000 });
    } else {
        setTimeout(() => {
            void initFirebaseAnalytics();
        }, 0);
    }
});
