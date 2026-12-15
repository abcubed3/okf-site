// Pure OKF v0.3 frontmatter parser and trust-tier evaluator.
// Shared between the browser playground (app.js) and local Node regression tests.

const OKF_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const OKF_RFC3339_RE = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;

function isValidCalendarDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Parses an OKF timestamp string, accepting strict RFC3339/RFC3339Nano
 * first and falling back to date-only YYYY-MM-DD (matching okf/pkg/bundle/concept.go).
 * Returns epoch milliseconds, or NaN if missing or malformed.
 */
export function parseOKFTimestamp(raw) {
    if (typeof raw !== 'string') return NaN;
    const s = raw.trim();
    if (!s) return NaN;

    const rfcMatch = s.match(OKF_RFC3339_RE);
    if (rfcMatch) {
        const year = Number(rfcMatch[1]);
        const month = Number(rfcMatch[2]);
        const day = Number(rfcMatch[3]);
        const hour = Number(rfcMatch[4]);
        const minute = Number(rfcMatch[5]);
        const second = Number(rfcMatch[6]);
        if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 60) {
            return NaN;
        }
        return Date.parse(s);
    }

    const dateMatch = s.match(OKF_DATE_ONLY_RE);
    if (dateMatch) {
        const year = Number(dateMatch[1]);
        const month = Number(dateMatch[2]);
        const day = Number(dateMatch[3]);
        if (!isValidCalendarDate(year, month, day)) {
            return NaN;
        }
        return Date.parse(`${s}T00:00:00Z`);
    }

    return NaN;
}

/**
 * Evaluates OKF Spec v0.3 §5.3 verification currency and derived trust tier:
 * - When generated.at is absent/empty, all non-empty verified entries are current.
 * - When generated.at is present but unparseable, fails closed to unverified
 *   with hasOutdatedVerifications = false and invalidGeneratedAt = true.
 * - When generated.at is valid, only verified entries with valid at >= generated.at are current.
 */
export function evaluateTrust(verifiedEntries = [], generatedAt = null) {
    const validEntries = (Array.isArray(verifiedEntries) ? verifiedEntries : [])
        .filter(e => e && typeof e.by === 'string' && e.by.trim() !== '');

    const trimmedGenAt = typeof generatedAt === 'string' ? generatedAt.trim() : '';
    const hasGeneratedAt = trimmedGenAt !== '';
    const genMs = hasGeneratedAt ? parseOKFTimestamp(trimmedGenAt) : NaN;

    if (hasGeneratedAt && Number.isNaN(genMs)) {
        return {
            trustTier: 'unverified',
            currentEntries: [],
            hasOutdatedVerifications: false,
            invalidGeneratedAt: true,
            displayText: 'unverified (invalid generated.at timestamp)'
        };
    }

    let currentEntries = [];
    let hasOutdatedVerifications = false;

    if (!hasGeneratedAt) {
        currentEntries = validEntries;
    } else {
        for (const entry of validEntries) {
            const verMs = parseOKFTimestamp(entry.at);
            if (Number.isNaN(verMs)) {
                continue;
            }
            if (verMs < genMs) {
                hasOutdatedVerifications = true;
                continue;
            }
            currentEntries.push(entry);
        }
    }

    let trustTier = 'unverified';
    if (currentEntries.length > 0) {
        const hasHuman = currentEntries.some(e => e.by.trim().toLowerCase().startsWith('human:'));
        trustTier = hasHuman ? 'human-reviewed' : 'machine-confirmed';
    }

    let displayText = trustTier;
    if (currentEntries.length > 0) {
        displayText += ` (${currentEntries.map(e => e.by).join(', ')})`;
    } else if (hasOutdatedVerifications) {
        displayText += ' (outdated: verified.at < generated.at)';
    } else if (validEntries.length > 0) {
        displayText += ' (missing or invalid verified.at)';
    }

    return {
        trustTier,
        currentEntries,
        hasOutdatedVerifications,
        invalidGeneratedAt: false,
        displayText
    };
}

function extractInlineField(line, fieldName) {
    const re = new RegExp(`\\b${fieldName}:\\s*(?:"([^"]*)"|'([^']*)'|([^"',}\\s]+))`);
    const match = line.match(re);
    if (!match) return null;
    if (match[1] !== undefined) return match[1];
    if (match[2] !== undefined) return match[2];
    return match[3];
}

/**
 * Parses an OKF v0.3 Markdown concept string into structured metadata,
 * trust-tier evaluation, links, and body text.
 */
export function parseConceptMarkdown(content) {
    const text = typeof content === 'string' ? content : '';
    const frontmatterRegex = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/;
    const match = text.match(frontmatterRegex);

    if (!match) {
        return {
            ok: false,
            statusType: 'error',
            statusMessage: 'Missing --- frontmatter ---',
            bodyText: text
        };
    }

    const frontmatterText = match[1];
    const bodyText = match[2] || '';

    const frontmatter = {};
    const tagsList = [];
    const sourcesList = [];
    const verifiedEntries = [];
    let currentVerifiedEntry = null;
    let generatedAt = null;
    let inVerifiedBlock = false;
    let inSourcesBlock = false;
    let inGeneratedBlock = false;
    let inTagsBlock = false;

    frontmatterText.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;

        if (trimmed.startsWith('tags:')) {
            inTagsBlock = true;
            inSourcesBlock = inVerifiedBlock = inGeneratedBlock = false;
            currentVerifiedEntry = null;
        } else if (trimmed.startsWith('sources:')) {
            inSourcesBlock = true;
            inTagsBlock = inVerifiedBlock = inGeneratedBlock = false;
            currentVerifiedEntry = null;
        } else if (trimmed.startsWith('generated:')) {
            inGeneratedBlock = true;
            inTagsBlock = inSourcesBlock = inVerifiedBlock = false;
            currentVerifiedEntry = null;
            const inlineAt = extractInlineField(trimmed, 'at');
            if (inlineAt !== null) generatedAt = inlineAt;
        } else if (trimmed.startsWith('verified:')) {
            inVerifiedBlock = true;
            inTagsBlock = inSourcesBlock = inGeneratedBlock = false;
            currentVerifiedEntry = null;
            const inlineBy = extractInlineField(trimmed, 'by');
            const inlineAt = extractInlineField(trimmed, 'at');
            if (inlineBy !== null) {
                verifiedEntries.push({ by: inlineBy, at: inlineAt });
            }
        } else if (line.match(/^[a-zA-Z0-9_-]+:/)) {
            inTagsBlock = inSourcesBlock = inVerifiedBlock = inGeneratedBlock = false;
            currentVerifiedEntry = null;
        }

        if (inTagsBlock && trimmed.startsWith('-')) {
            const tagItem = trimmed.replace(/^-\s*/, '').trim().replace(/^["']|["']$/g, '');
            if (tagItem) tagsList.push(tagItem);
        }

        if (inSourcesBlock) {
            const srcMatch = trimmed.match(/^(?:-\s*(?:\{\s*)?)?(?:resource|uri):\s*([^,}]+)$/);
            if (srcMatch) {
                const uri = srcMatch[1].trim().replace(/^["']|["']$/g, '');
                if (uri) sourcesList.push(uri);
            }
        }

        if (inGeneratedBlock && !trimmed.startsWith('generated:')) {
            const genAt = extractInlineField(trimmed, 'at');
            if (genAt !== null) generatedAt = genAt;
        }

        if (inVerifiedBlock && !trimmed.startsWith('verified:')) {
            if (trimmed.startsWith('-')) {
                currentVerifiedEntry = { by: '', at: null };
                verifiedEntries.push(currentVerifiedEntry);
            } else if (!currentVerifiedEntry) {
                currentVerifiedEntry = { by: '', at: null };
                verifiedEntries.push(currentVerifiedEntry);
            }
            const byVal = extractInlineField(trimmed, 'by');
            if (byVal !== null && currentVerifiedEntry) currentVerifiedEntry.by = byVal;
            const atVal = extractInlineField(trimmed, 'at');
            if (atVal !== null && currentVerifiedEntry) currentVerifiedEntry.at = atVal;
        }

        const isIndented = /^\s/.test(line);
        const separatorIdx = line.indexOf(':');
        if (!isIndented && separatorIdx > 0 && !trimmed.startsWith('-')) {
            const key = line.substring(0, separatorIdx).trim();
            let val = line.substring(separatorIdx + 1).trim();

            if (val.startsWith('[') && val.endsWith(']')) {
                val = val.substring(1, val.length - 1)
                    .split(',')
                    .map(item => item.trim().replace(/^["']|["']$/g, ''))
                    .filter(Boolean);
            } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.substring(1, val.length - 1);
            }

            if (!frontmatter[key] && val !== '') {
                frontmatter[key] = val;
            }
        }
    });

    if (tagsList.length > 0 && !Array.isArray(frontmatter.tags)) {
        frontmatter.tags = tagsList;
    }

    if (!frontmatter.type) {
        return {
            ok: false,
            statusType: 'error',
            statusMessage: 'Missing "type" (skipped in v0.3)',
            bodyText
        };
    }

    const statusType = (!frontmatter.title || !frontmatter.description) ? 'warning' : 'success';
    const statusMessage = statusType === 'warning'
        ? 'Missing recommended title/description'
        : 'Valid OKF v0.3';

    const linkRegex = /\[([^\]]+)\]\(([^)]+\.md)\)/g;
    const links = [];
    let linkMatch;
    while ((linkMatch = linkRegex.exec(bodyText)) !== null) {
        links.push(linkMatch[2]);
    }

    let inferredId = 'concepts/untitled';
    if (frontmatter.title) {
        const lowerType = frontmatter.type.toLowerCase();
        const folder = lowerType.includes('table') ? 'tables'
            : lowerType.includes('metric') ? 'metrics'
            : lowerType.includes('api') ? 'apis'
            : 'concepts';
        const slug = frontmatter.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        inferredId = `${folder}/${slug}`;
    }

    const rawVer = String(frontmatter.okf_version || '0.3').replace(/^v/i, '');
    const version = `v${rawVer}`;

    const statusVal = frontmatter.status || 'stable';
    const lifecycleStatus = (statusVal === 'deprecated' && frontmatter.superseded_by)
        ? `deprecated → ${frontmatter.superseded_by}`
        : statusVal;

    const tags = Array.isArray(frontmatter.tags)
        ? frontmatter.tags
        : (frontmatter.tags ? [frontmatter.tags] : []);

    const trust = evaluateTrust(verifiedEntries, generatedAt);

    return {
        ok: true,
        statusType,
        statusMessage,
        frontmatter,
        inferredId,
        version,
        type: frontmatter.type,
        title: frontmatter.title || '(Untitled)',
        description: frontmatter.description || '(No description)',
        lifecycleStatus,
        staleAfter: frontmatter.stale_after || 'None',
        resource: frontmatter.resource || 'None',
        tags,
        sources: sourcesList,
        links,
        generatedAt,
        verifiedEntries,
        trust,
        bodyText
    };
}
