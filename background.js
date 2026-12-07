importScripts('vendor/tldts.min.js', 'domain.js');

async function safeFetch(input, init) {
    try {
        const res = await fetch(input, init);
        const text = await res.text();
        return {
            ok: res.ok,
            status: res.status,
            text: text,
            url: res.url || String(input || ''),
            redirected: res.redirected,
            contentType: res.headers.get('content-type') || '',
            responseType: res.type || ''
        };
    } catch(e) {
        return {
            ok: false,
            status: 0,
            text: String(e),
            url: String(input || ''),
            redirected: false,
            contentType: '',
            responseType: ''
        };
    }
}

function decodeHtml(text) {
    return String(text || '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function stripTags(text) {
    return decodeHtml(text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function exactCompanyKey(name) {
    return String(name || '').replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function readAiqichaValue(...values) {
    for (const value of values) {
        if (typeof value !== 'string' && typeof value !== 'number') continue;
        const text = decodeHtml(String(value).replace(/<[^>]*>/g, '')).trim();
        if (text && !/^(?:[-\u2013\u2014]+|N\/A|null|undefined|\u6682\u65e0|\u65e0|\u672a\u77e5)$/i.test(text)) return text;
    }
    return '';
}

function readAiqichaCompany(record) {
    return {
        company: readAiqichaValue(record.entName, record.companyName, record.titleName),
        legal: readAiqichaValue(record.legalPerson, record.legalPersonName, record.titleLegal),
        capital: readAiqichaValue(record.regCap, record.regCapital, record.registeredCapital),
        phone: readAiqichaValue(record.telephone, record.phoneinfo?.[0]?.phone, record.contactPhone),
        email: readAiqichaValue(record.email, record.emailinfo?.[0]?.email, record.contactEmail)
    };
}

function hasAiqichaDetailData(fields) {
    if (!fields) return false;
    return !!(fields.legal || fields.capital || fields.phone || fields.email);
}

function mergeAiqichaFields(primary, fallback, companyName) {
    primary = primary || {};
    fallback = fallback || {};
    return {
        company: primary.company || fallback.company || companyName || '',
        legal: primary.legal || fallback.legal || '',
        capital: primary.capital || fallback.capital || '',
        phone: primary.phone || fallback.phone || '',
        email: primary.email || fallback.email || ''
    };
}

function getAiqichaRestrictionReason(response) {
    if (!response) return 'empty_response';
    if (response.responseType === 'opaqueredirect') return 'redirect_challenge';
    if (response.status === 401 || response.status === 403 || response.status === 429) {
        return 'http_' + response.status;
    }

    const source = String(response.text || '');
    if (!source.trim()) return 'empty_response';

    const responseUrl = String(response.url || '');
    if (responseUrl && !/^https:\/\/aiqicha\.baidu\.com(?:\/|$)/i.test(responseUrl)) {
        if (/captcha|verify|wappass\.baidu\.com|passport\.baidu\.com/i.test(responseUrl)) {
            return 'captcha_redirect';
        }
        return 'unexpected_redirect';
    }

    const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (/\u5b89\u5168\u9a8c\u8bc1|\u767e\u5ea6\u5b89\u5168\u9a8c\u8bc1|\u8bbf\u95ee\u5f02\u5e38|\u8bbf\u95ee\u53d7\u9650|\u9a8c\u8bc1\u7801|\u8bf7\u6c42\u5f02\u5e38|\u8bbf\u95ee\u8fc7\u4e8e\u9891\u7e41/.test(title)) {
        return 'challenge_page';
    }
    if (/wappass\.baidu\.com\/static\/captcha|\u767e\u5ea6\u5b89\u5168\u9a8c\u8bc1|\u8bf7\u5b8c\u6210(?:\u5b89\u5168)?\u9a8c\u8bc1/.test(source)) {
        return 'challenge_page';
    }

    return '';
}

function looksLikeAiqichaNoResults(html) {
    const source = String(html || '');
    return /\u6682\u65e0(?:\u76f8\u5173)?(?:\u4f01\u4e1a|\u641c\u7d22\u7ed3\u679c|\u6570\u636e)/.test(source)
        || /\u672a\u627e\u5230(?:\u76f8\u5173)?(?:\u4f01\u4e1a|\u641c\u7d22\u7ed3\u679c)/.test(source)
        || /\u6ca1\u6709\u627e\u5230(?:\u76f8\u5173)?(?:\u4f01\u4e1a|\u641c\u7d22\u7ed3\u679c)/.test(source);
}

function getAiqichaLoginState(html) {
    const source = String(html || '');
    const normalizeState = (value) => {
        const normalized = String(value || '').replace(/["']/g, '').toLowerCase();
        if (normalized === '1' || normalized === 'true') return true;
        if (normalized === '0' || normalized === 'false' || normalized === 'null') return false;
        return null;
    };

    const globalStatus = source.match(/\bwindow\.loginStatus\s*=\s*(true|false|null|[01]|["'][01]["'])/i);
    if (globalStatus) return normalizeState(globalStatus[1]);

    const pageStatus = source.match(/["'](?:isLogin|loginStatus|hasLogin)["']\s*:\s*(true|false|null|[01]|["'][01]["'])/i);
    if (pageStatus) return normalizeState(pageStatus[1]);

    if (/["'](?:userInfo|userName)["']\s*:\s*null/i.test(source)
        || /["']logintype["']\s*:\s*0/i.test(source)
        || /\u8bf7\u5148\u767b\u5f55|\u767b\u5f55\u540e(?:\u67e5\u770b|\u83b7\u53d6|\u67e5\u8be2)|\u60a8\u8fd8\u672a\u767b\u5f55|\u672a\u767b\u5f55/.test(source)) {
        return false;
    }

    return null;
}

async function fetchAiqichaPage(url) {
    return await safeFetch(url, {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: {
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        }
    });
}

function extractAiqichaPageData(html) {
    const source = String(html || '');
    const marker = /\bwindow\.pageData\s*=\s*/.exec(source);
    if (!marker) return null;

    let i = marker.index + marker[0].length;
    if (i >= source.length || (source[i] !== '{' && source[i] !== '[')) return null;

    const start = i;
    let depth = 0;
    let inString = false;
    let stringQuote = '';
    let escaped = false;

    for (; i < source.length; i++) {
        const ch = source[i];
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === stringQuote) {
                inString = false;
                stringQuote = '';
            }
            continue;
        }

        if (ch === '"' || ch === "'") {
            inString = true;
            stringQuote = ch;
            continue;
        }

        if (ch === '{' || ch === '[') {
            depth++;
        } else if (ch === '}' || ch === ']') {
            depth--;
            if (depth === 0) {
                const jsonText = source.slice(start, i + 1);
                try {
                    return JSON.parse(jsonText);
                } catch (e) {
                    return null;
                }
            }
        }
    }

    return null;
}

function findAiqichaResultList(value, depth) {
    if (depth > 6 || value == null) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text) return [];
        try {
            return findAiqichaResultList(JSON.parse(text), depth + 1);
        } catch (e) {
            return [];
        }
    }
    if (typeof value === 'object') {
        const keys = ['resultList', 'list', 'items', 'data', 'result'];
        for (const key of keys) {
            if (value[key] == null) continue;
            const found = findAiqichaResultList(value[key], depth + 1);
            if (found.length) return found;
        }
    }
    return [];
}

const AIQICHA_ORIGIN = 'https://aiqicha.baidu.com';

function getAiqichaDetailId(value) {
    const id = String(value ?? '');
    return /^[a-z0-9_-]{5,}$/i.test(id) ? id : '';
}

function findAiqichaSearchMatches(html, queryKey) {
    const list = findAiqichaResultList(extractAiqichaPageData(html), 0);
    const matches = new Map();
    const unmatchedIds = [];
    for (const record of list) {
        if (!record || typeof record !== 'object') continue;
        const fields = readAiqichaCompany(record);
        if (exactCompanyKey(fields.company) !== queryKey) continue;
        const id = getAiqichaDetailId(record.pid);
        if (!id) unmatchedIds.push({ id, fields });
        else if (!matches.has(id)) matches.set(id, { id, fields });
    }
    if (matches.size || unmatchedIds.length) {
        return { matches: [...matches.values(), ...unmatchedIds], hasResults: true };
    }

    // Fall back to an explicitly named company link if structured results are missing.
    for (const [, attributes, label] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const path = attributes.match(/(?:^|\s)href\s*=\s*["']([^"']+)["']/i)?.[1] || '';
        const id = path.match(/^(?:https:\/\/aiqicha\.baidu\.com)?\/company_detail_([a-z0-9_-]{5,})(?:[?#][^\s]*)?$/i)?.[1];
        const title = attributes.match(/(?:^|\s)title\s*=\s*["']([^"']+)["']/i)?.[1];
        const name = readAiqichaValue(title, label);
        if (id && exactCompanyKey(name) === queryKey) matches.set(id, { id, fields: { company: name } });
    }
    return { matches: [...matches.values()], hasResults: list.length > 0 };
}

function findAiqichaDetailFields(html, id, queryKey) {
    const data = extractAiqichaPageData(html);
    const pending = [data];
    while (pending.length) {
        const record = pending.pop();
        if (!record || typeof record !== 'object') continue;
        // Related companies are commonly listed in arrays. Only use the profile's own objects.
        if (Array.isArray(record)) continue;

        const rawId = record.pid ?? record.companyId;
        const fields = readAiqichaCompany(record);
        if (String(rawId ?? '') === id && (!fields.company || exactCompanyKey(fields.company) === queryKey)
            && hasAiqichaDetailData(fields)) return fields;
        pending.push(...Object.values(record).filter(value => value && typeof value === 'object'));
    }
    return null;
}

async function queryAiqichaCompany(query) {
    const result = { source: 'aiqicha' };
    const name = String(query || '').trim();
    if (!name) return { ...result, error: 'invalid_query' };
    result.url = AIQICHA_ORIGIN + '/s?q=' + encodeURIComponent(name);
    const search = await fetchAiqichaPage(result.url);
    const searchRestriction = getAiqichaRestrictionReason(search);
    result.debug = { searchStatus: search.status };
    if (searchRestriction) return { ...result, error: 'aiqicha_restricted', restrictionReason: searchRestriction };
    if (!search.ok) return { ...result, error: 'search_failed' };

    const queryKey = exactCompanyKey(name);
    const { matches, hasResults } = findAiqichaSearchMatches(search.text, queryKey);
    const loginState = getAiqichaLoginState(search.text);
    if (matches.length > 1) return { ...result, error: 'ambiguous_company' };
    if (!matches.length) {
        if (loginState === false) return { ...result, error: 'aiqicha_restricted', restrictionReason: 'login_required' };
        if (hasResults || (loginState === true && looksLikeAiqichaNoResults(search.text))) {
            return { ...result, error: 'not_found' };
        }
        return { ...result, error: 'aiqicha_restricted', restrictionReason: 'session_required' };
    }

    const { id, fields: searchFields } = matches[0];
    let fields = searchFields;
    let detailRestriction = '';
    let detailUnavailable = false;
    if (id && [searchFields.legal, searchFields.capital, searchFields.phone, searchFields.email].some(value => !value)) {
        const detailUrl = AIQICHA_ORIGIN + '/company_detail_' + id;
        const detail = await fetchAiqichaPage(detailUrl);
        detailRestriction = getAiqichaRestrictionReason(detail);
        result.debug.detailStatus = detail.status;
        if (!detailRestriction && detail.ok) {
            const detailFields = findAiqichaDetailFields(detail.text, id, queryKey);
            if (detailFields) fields = mergeAiqichaFields(detailFields, searchFields, name);
            else if (getAiqichaLoginState(detail.text) === false) detailRestriction = 'login_required';
            else detailUnavailable = true;
        } else if (!detailRestriction) {
            detailUnavailable = true;
        }
    }

    if (loginState === false || detailRestriction) {
        const restrictionReason = detailRestriction || 'login_required';
        if (!hasAiqichaDetailData(fields)) {
            return { ...result, ...fields, error: 'aiqicha_restricted', restrictionReason };
        }
        return { ...result, ...fields, warning: 'aiqicha_restricted', restrictionReason };
    }
    if (detailUnavailable && !hasAiqichaDetailData(fields)) {
        return { ...result, ...fields, error: 'detail_unavailable' };
    }
    return { ...result, ...fields };
}

const TIAN_YAN_CHA_ICP_ORIGIN = 'https://beian.tianyancha.com';

function readIcpCell(html) {
    return decodeHtml(String(html || '').replace(/<[^>]*>/g, '')).trim();
}

function icpDomainMatches(cell, domain) {
    return readIcpCell(cell.replace(/<br\b[^>]*>/gi, ' '))
        .toLowerCase().split(/[\s,\u3001\uff0c;]+/).includes(domain);
}

function findTianyanchaIcpRecord(html, domain) {
    const tables = html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi);
    for (const [, table] of tables) {
        const headings = Array.from(table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi), match => readIcpCell(match[1]));
        const numberIndex = headings.indexOf('\u7f51\u7ad9\u5907\u6848/\u8bb8\u53ef\u8bc1\u53f7');
        const ownerIndex = headings.indexOf('\u4e3b\u529e\u5355\u4f4d\u540d\u79f0');
        const domainIndex = headings.indexOf('\u7f51\u7ad9\u57df\u540d');
        if ([numberIndex, ownerIndex, domainIndex].includes(-1)) continue;

        for (const [, row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
            const cells = Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), match => match[1]);
            if (cells.length <= Math.max(numberIndex, ownerIndex, domainIndex)) continue;
            if (!icpDomainMatches(cells[domainIndex], domain)) continue;

            const numberCell = cells[numberIndex];
            const icpNumber = readIcpCell(numberCell);
            if (!icpNumber || icpNumber === '-') continue;
            const ownerCell = cells[ownerIndex];
            const owner = readIcpCell(ownerCell);
            const companyProfile = ownerCell.match(/<a\b[^>]*\shref\s*=\s*["']https:\/\/www\.tianyancha\.com\/company\/\d+\/?["'][^>]*>([\s\S]*?)<\/a>/i);
            const detailLink = numberCell.match(/\bhref\s*=\s*["']([^"']+)["']/i);
            const path = detailLink?.[1].match(/^(?:https:\/\/beian\.tianyancha\.com)?(\/i[a-z0-9]+)\/?$/i)?.[1];
            return {
                icpNumber,
                company: owner === '-' ? '' : owner,
                hasCompanyProfile: !!companyProfile && readIcpCell(companyProfile[1]) === owner,
                detailUrl: path ? TIAN_YAN_CHA_ICP_ORIGIN + path : ''
            };
        }
    }
    return null;
}

function readTianyanchaIcpStatus(html, domain, icpNumber) {
    for (const [, table] of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
        const fields = new Map();
        for (const [, row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
            const cells = Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), match => match[1]);
            for (let i = 0; i + 1 < cells.length; i += 2) {
                fields.set(readIcpCell(cells[i]), cells[i + 1]);
            }
        }
        if (readIcpCell(fields.get('\u7f51\u7ad9\u5907\u6848/\u8bb8\u53ef\u53f7')) !== icpNumber) continue;
        if (!icpDomainMatches(fields.get('\u7f51\u7ad9\u57df\u540d') || '', domain)) continue;

        const status = readIcpCell(fields.get('\u4e3b\u529e\u5355\u4f4d\u6027\u8d28'));
        return status === '-' ? '' : status;
    }
    return '';
}

function fetchTianyanchaIcpPage(url) {
    return safeFetch(url, {
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(6500),
        headers: { 'Accept': 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' }
    });
}

async function queryTianyanchaIcp(query) {
    const domain = getDomainTarget(query)?.registeredDomain;
    const result = { source: 'tianyancha', company: '', icpNumber: '', icpStatus: '' };
    if (!domain) return { ...result, error: 'invalid_domain' };

    result.url = TIAN_YAN_CHA_ICP_ORIGIN + '/search/' + encodeURIComponent(domain);
    const search = await fetchTianyanchaIcpPage(result.url);
    result.debug = { domain, searchUrl: result.url, searchStatus: search.status };
    if (!search.ok) return { ...result, error: 'fetch_failed' };

    const record = findTianyanchaIcpRecord(search.text, domain);
    if (!record) {
        const noResults = /\u6ca1\u6709\u627e\u5230\u76f8\u5173\u7ed3\u679c/.test(search.text);
        return { ...result, error: noResults ? 'not_found' : 'no_matching_record' };
    }

    result.company = record.company;
    result.icpNumber = record.icpNumber;
    result.detailUrl = record.detailUrl;
    if (record.detailUrl) {
        const detail = await fetchTianyanchaIcpPage(record.detailUrl);
        result.debug.detailUrl = record.detailUrl;
        result.debug.detailStatus = detail.status;
        if (detail.ok) result.icpStatus = readTianyanchaIcpStatus(detail.text, domain, record.icpNumber);
    }
    if (result.icpStatus) {
        result.icpStatusSource = 'detail';
    } else if (record.hasCompanyProfile && /(?:\u6709\u9650\u516c\u53f8|\u6709\u9650\u8d23\u4efb\u516c\u53f8)$/.test(record.company)) {
        result.icpStatus = '\u4f01\u4e1a';
        result.icpStatusSource = 'company_profile';
    }
    result.debug.icpStatusSource = result.icpStatusSource || 'unavailable';
    result.canLookupCompany = result.icpStatus !== '\u4e2a\u4eba'
        && (result.icpStatus === '\u4f01\u4e1a' || record.hasCompanyProfile);
    return result;
}

const VIRUSTOTAL_CATEGORIES = ['malicious', 'suspicious', 'harmless', 'undetected', 'timeout',
    'confirmed-timeout', 'failure', 'type-unsupported'];

function normalizeVirusTotalReport(attributes) {
    const stats = attributes?.last_analysis_stats;
    if (!stats || typeof stats !== 'object' || Array.isArray(stats)) return null;

    const counts = Object.fromEntries(VIRUSTOTAL_CATEGORIES.map(category => {
        const count = stats[category];
        return [category, Number.isSafeInteger(count) && count > 0 ? count : 0];
    }));
    const { malicious, suspicious, harmless, undetected } = counts;
    const ratedEngines = malicious + suspicious + harmless + undetected;
    const totalEngines = Object.values(counts).reduce((total, count) => total + count, 0);
    const status = malicious ? 'Malicious' : suspicious ? 'Suspicious' : harmless ? 'Clean' : 'Undetected';
    const priority = { malicious: 0, suspicious: 1, harmless: 2, undetected: 3 };
    const vendors = Object.entries(attributes.last_analysis_results || {}).map(([name, verdict]) => ({
        name,
        category: VIRUSTOTAL_CATEGORIES.includes(verdict?.category) ? verdict.category : 'unknown',
        result: typeof verdict?.result === 'string' ? verdict.result.trim() : ''
    })).sort((a, b) => (priority[a.category] ?? 4) - (priority[b.category] ?? 4));

    return { maliciousCount: malicious, totalEngines, ratedEngines, suspiciousCount: suspicious, status, vendors };
}

async function queryVirusTotalDomain(domain, apiKey) {
    const result = { source: 'virustotal' };
    if (getDomainTarget(domain)?.hostname !== domain || !domain) {
        return { ...result, error: 'invalid_domain' };
    }
    if (typeof apiKey !== 'string' || !apiKey.trim()) return { ...result, error: 'missing_key' };

    const url = 'https://www.virustotal.com/api/v3/domains/' + encodeURIComponent(domain);
    const response = await safeFetch(url, {
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { 'x-apikey': apiKey.trim(), Accept: 'application/json' }
    });
    result.debug = { domain, apiStatus: response.status };

    if (!response.ok) {
        const errors = { 401: 'invalid_key', 403: 'access_denied', 404: 'no_data', 429: 'rate_limited' };
        return { ...result, error: errors[response.status] || 'request_failed' };
    }

    let report;
    try {
        report = normalizeVirusTotalReport(JSON.parse(response.text)?.data?.attributes);
    } catch {
        return { ...result, error: 'invalid_response' };
    }
    if (!report || !report.ratedEngines) return { ...result, ...report, error: 'no_data' };
    return { ...result, ...report };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
        if (msg && msg.type === 'resolveTarget') {
            const target = msg.target || '';
            let ip = '';
            
            if (target && getDomainTarget(target)?.hostname === target) {
                const r = await safeFetch('https://223.5.5.5/resolve?name=' + encodeURIComponent(target) + '&type=A', {
                    signal: AbortSignal.timeout(6500)
                });
                if (r.ok) {
                    try {
                        const j = JSON.parse(r.text);
                        const answers = (j?.Status === 0 || j?.Status == null) && Array.isArray(j?.Answer)
                            ? j.Answer : [];
                        const record = answers.find(answer => answer?.type === 1 && typeof answer.data === 'string'
                            && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(answer.data)
                            && answer.data.split('.').every(octet => Number(octet) <= 255));
                        if (record) ip = record.data;
                    } catch(e) {
                        // DNS解析失败，保持ip为空
                    }
                }
            }
            
            sendResponse({ ip: ip });
            return;
        }

        if (msg && msg.type === 'queryVirusTotal') {
            try {
                sendResponse(await queryVirusTotalDomain(msg.domain, msg.apiKey));
            } catch {
                sendResponse({ source: 'virustotal', error: 'request_failed' });
            }
            return;
        }

        if (msg && msg.type === 'queryTianyanchaIcp') {
            try {
                sendResponse(await queryTianyanchaIcp(msg.query));
            } catch (error) {
                sendResponse({ source: 'tianyancha', error: 'lookup_failed', debug: { error: String(error) } });
            }
            return;
        }

        if (msg && msg.type === 'queryICP') {
            try {
                sendResponse(await queryAiqichaCompany(msg.query));
            } catch {
                sendResponse({ source: 'aiqicha', error: 'request_failed' });
            }
            return;
        }
        sendResponse({});
    })();
    return true;
});

