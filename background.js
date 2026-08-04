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

function normalizeCompanyName(name) {
    return stripTags(name)
        .toLowerCase()
        .replace(/[·•\s　、,，.。()（）【】\[\]{}<>]/g, '')
        .replace(/有限责任公司|股份有限公司|集团有限公司|有限公司|公司|集团/g, '');
}

function scoreCompanyMatch(query, candidateName, candidatePath) {
    const q = normalizeCompanyName(query);
    const c = normalizeCompanyName(candidateName);
    let score = 0;

    if (q && c) {
        if (q === c) score += 100;
        else if (c.includes(q) || q.includes(c)) score += 80;
        else {
            const qHead = q.slice(0, Math.min(q.length, 8));
            const cHead = c.slice(0, Math.min(c.length, 8));
            if (qHead && cHead && qHead === cHead) score += 35;
            if (q.length >= 4 && c.length >= 4 && q.slice(0, 4) === c.slice(0, 4)) score += 20;
        }
    }

    if (candidatePath) {
        if (/company_detail_/i.test(candidatePath)) score += 10;
        if (/\/company\//i.test(candidatePath)) score += 8;
    }

    return score;
}

function collectAiqichaCandidates(html, query) {
    const candidates = [];
    const seen = new Set();
    const source = String(html || '');

    function addCandidate(path, name, kind) {
        if (!path) return;
        const cleanPath = decodeHtml(path).trim();
        if (!cleanPath) return;
        if (seen.has(cleanPath)) return;
        seen.add(cleanPath);
        candidates.push({
            path: cleanPath,
            name: stripTags(name || ''),
            kind: kind || 'unknown',
            score: scoreCompanyMatch(query, name, cleanPath)
        });
    }

    const anchorRe = /<a[^>]*href="([^"]*(?:company_detail_|\/company\/)[^"]*)"[^>]*>([\s\S]{0,180}?)<\/a>/gi;
    let m;
    while ((m = anchorRe.exec(source))) {
        addCandidate(m[1], m[2], 'anchor');
    }

    const jsonNameFirstRe = /"(?:entName|companyName|name|title)"\s*:\s*"([^"]{1,120})"[\s\S]{0,220}?"(?:href|url)"\s*:\s*"([^"]*(?:company_detail_|\/company\/)[^"]+)"/gi;
    while ((m = jsonNameFirstRe.exec(source))) {
        addCandidate(m[2], m[1], 'json');
    }

    const jsonPathFirstRe = /"(?:href|url)"\s*:\s*"([^"]*(?:company_detail_|\/company\/)[^"]+)"[\s\S]{0,220}?"(?:entName|companyName|name|title)"\s*:\s*"([^"]{1,120})"/gi;
    while ((m = jsonPathFirstRe.exec(source))) {
        addCandidate(m[1], m[2], 'json');
    }

    const plainPathRe = /(\/(?:company_detail_[a-zA-Z0-9_\-]+|company\/[a-zA-Z0-9_\-]+))/gi;
    while ((m = plainPathRe.exec(source))) {
        const path = m[1];
        const windowStart = Math.max(0, m.index - 160);
        const windowEnd = Math.min(source.length, m.index + path.length + 220);
        const snippet = source.slice(windowStart, windowEnd);
        const nameMatch = snippet.match(/"(?:entName|companyName|name|title)"\s*:\s*"([^"]{1,120})"/i)
            || snippet.match(/title="([^"]{1,120})"/i)
            || snippet.match(/>([^<]{2,120})</);
        addCandidate(path, nameMatch && nameMatch[1], 'path');
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
}

function extractAiqichaFields(html) {
    const source = String(html || '');

    function pick(reArr) {
        for (const re of reArr) {
            const m = source.match(re);
            if (m && m[1]) return stripTags(m[1]);
        }
        return '';
    }

    const company = pick([
        /"entName"\s*:\s*"([^"]{1,120})"/i,
        /"companyName"\s*:\s*"([^"]{1,120})"/i,
        /<title>\s*([^<>{}]{1,120}?)\s*-\s*爱企查\s*<\/title>/i,
        /公司名称[^<]*>([^<]{1,120})</i,
        /企业名称[^<]*>([^<]{1,120})</i
    ]);

    const legal = pick([
        /"legalPersonName"\s*:\s*"([^"]{1,80})"/i,
        /"legalPerson"\s*:\s*"([^"]{1,80})"/i,
        /法定代表人[^<]*>([^<]{1,80})</i,
        /法人代表[^<]*>([^<]{1,80})</i,
        /法人[^<]*>([^<]{1,80})</i
    ]);

    const capital = pick([
        /"regCapital"\s*:\s*"([^"]{1,80})"/i,
        /"registeredCapital"\s*:\s*"([^"]{1,80})"/i,
        /注册资本[^<]*>([^<]{1,80})</i,
        /注册资金[^<]*>([^<]{1,80})</i
    ]);

    const phone = pick([
        /"telephone"\s*:\s*"([^"]{3,40})"/i,
        /电话[^<]*>([^<]{3,40})</i,
        /联系电话[^<]*>([^<]{3,40})</i
    ]);

    const email = pick([
        /"email"\s*:\s*"([^"]{3,80})"/i,
        /邮箱[^<]*>([^<]{3,80})</i,
        /电子邮箱[^<]*>([^<]{3,80})</i,
        /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
    ]);

    return { company, legal, capital, phone, email };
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
        headers: {
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        }
    });
}

function extractAiqichaPageData(html) {
    const source = String(html || '');
    const marker = 'window.pageData =';
    const idx = source.indexOf(marker);
    if (idx < 0) return null;

    let i = idx + marker.length;
    while (i < source.length && /\s/.test(source[i])) i++;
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

function scoreAiqichaSearchCandidate(normalizedQuery, name, item, index) {
    const normalizedName = normalizeCompanyName(name);
    let score = 0;

    if (normalizedQuery && normalizedName) {
        if (normalizedQuery === normalizedName) score += 120;
        else if (normalizedName.includes(normalizedQuery) || normalizedQuery.includes(normalizedName)) score += 90;
        else {
            const qHead = normalizedQuery.slice(0, Math.min(8, normalizedQuery.length));
            const nHead = normalizedName.slice(0, Math.min(8, normalizedName.length));
            if (qHead && nHead && qHead === nHead) score += 40;
            if (normalizedQuery.slice(0, 4) === normalizedName.slice(0, 4)) score += 20;
        }
    }

    if ((item.openStatus || '') === '\u5b58\u7eed') score += 5;
    if (item.legalPerson) score += 3;
    if (item.titleLegal) score += 2;
    if (item.regCap) score += 3;
    if (item.telephone || item.phoneinfoCount) score += 2;
    if (item.email || item.emailinfoCount) score += 2;
    score += Math.max(0, 20 - index);
    return score;
}

function normalizeAiqichaSearchItem(item, index, normalizedQuery) {
    const name = stripTags(item.titleName || item.entName || item.companyName || item.name || '');
    return {
        index: index,
        pid: item.pid || '',
        name: name,
        score: scoreAiqichaSearchCandidate(normalizedQuery, name, item, index),
        item: item,
        fields: {
            company: name,
            legal: stripTags(item.legalPerson || item.titleLegal || ''),
            capital: stripTags(item.regCap || ''),
            phone: stripTags(item.telephone || (item.phoneinfo && item.phoneinfo[0] && item.phoneinfo[0].phone) || ''),
            email: stripTags(item.email || (item.emailinfo && item.emailinfo[0] && item.emailinfo[0].email) || '')
        }
    };
}

function buildAiqichaSearchResultFromPageData(pageData, query, sourceLabel) {
    const normalizedQuery = normalizeCompanyName(query);
    const resultList = findAiqichaResultList(pageData, 0);
    const parsedCandidates = Array.isArray(resultList)
        ? resultList.map((item, index) => normalizeAiqichaSearchItem(item, index, normalizedQuery)).filter(x => x.name)
        : [];
    parsedCandidates.sort((a, b) => b.score - a.score);

    if (!parsedCandidates.length) return null;

    const best = parsedCandidates[0];
    return {
        pageData: pageData,
        resultCount: parsedCandidates.length,
        selected: {
            index: best.index,
            pid: best.pid,
            name: best.name,
            score: best.score,
            source: sourceLabel
        },
        fields: best.fields,
        sample: best.item,
        candidates: parsedCandidates.slice(0, 5)
    };
}

function extractAiqichaSearchResult(input, query) {
    const isStringInput = typeof input === 'string';
    const source = isStringInput ? String(input || '') : '';
    const pageData = isStringInput ? extractAiqichaPageData(source) : input;
    const parsedResult = buildAiqichaSearchResultFromPageData(pageData, query, isStringInput ? 'parsed-list' : 'tab-pageData');

    if (parsedResult) return parsedResult;
    if (!isStringInput) return null;

    const normalizedQuery = normalizeCompanyName(query);

    function extractWindowValue(windowText, patterns) {
        for (const re of patterns) {
            const m = windowText.match(re);
            if (m && m[1]) return stripTags(m[1]);
        }
        return '';
    }

    const titleRe = /"(?:titleName|entName|companyName)"\s*:\s*"([^"]{1,200})"/gi;
    const rawCandidates = [];
    const seen = new Set();
    let m;
    let guard = 0;
    while ((m = titleRe.exec(source)) && guard < 40) {
        guard++;
        const name = stripTags(m[1]);
        const key = normalizeCompanyName(name) || name;
        if (!name || seen.has(key)) continue;
        seen.add(key);

        const windowStart = Math.max(0, m.index - 260);
        const windowEnd = Math.min(source.length, m.index + 6000);
        const windowText = source.slice(windowStart, windowEnd);
        const legal = extractWindowValue(windowText, [
            /"legalPerson"\s*:\s*"([^"]{1,80})"/i,
            /"titleLegal"\s*:\s*"([^"]{1,80})"/i,
            /\u6cd5\u5b9a\u4ee3\u8868\u4eba[^<]*>([^<]{1,80})</i,
            /\u6cd5\u4eba\u4ee3\u8868[^<]*>([^<]{1,80})</i,
            /\u6cd5\u4eba[^<]*>([^<]{1,80})</i
        ]);
        const capital = extractWindowValue(windowText, [
            /"regCap"\s*:\s*"([^"]{1,80})"/i,
            /"registeredCapital"\s*:\s*"([^"]{1,80})"/i,
            /\u6ce8\u518c\u8d44\u672c[^<]*>([^<]{1,80})</i,
            /\u6ce8\u518c\u8d44\u91d1[^<]*>([^<]{1,80})</i
        ]);
        const phone = extractWindowValue(windowText, [
            /"telephone"\s*:\s*"([^"]{3,40})"/i,
            /\u7535\u8bdd[^<]*>([^<]{3,40})</i,
            /\u8054\u7cfb\u7535\u8bdd[^<]*>([^<]{3,40})</i
        ]);
        const email = extractWindowValue(windowText, [
            /"email"\s*:\s*"([^"]{3,80})"/i,
            /\u90ae\u7bb1[^<]*>([^<]{3,80})</i,
            /\u7535\u5b50\u90ae\u7bb1[^<]*>([^<]{3,80})</i,
            /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
        ]);
        const pidMatch = windowText.match(/"pid"\s*:\s*"([^"]{5,})"/i);
        const regNoMatch = windowText.match(/"regNo"\s*:\s*"([^"]{5,})"/i);

        rawCandidates.push({
            index: rawCandidates.length,
            pid: pidMatch ? pidMatch[1] : '',
            regNo: regNoMatch ? regNoMatch[1] : '',
            name: name,
            score: scoreAiqichaSearchCandidate(normalizedQuery, name, { legalPerson: legal, titleLegal: legal, regCap: capital, telephone: phone, email: email }, rawCandidates.length),
            fields: {
                company: name,
                legal: legal,
                capital: capital,
                phone: phone,
                email: email
            },
            sample: windowText.slice(0, 1200)
        });
    }

    rawCandidates.sort((a, b) => b.score - a.score);
    if (rawCandidates.length) {
        const best = rawCandidates[0];
        return {
            pageData: pageData,
            resultCount: rawCandidates.length,
            selected: {
                index: best.index,
                pid: best.pid,
                regNo: best.regNo,
                name: best.name,
                score: best.score,
                source: 'raw-window'
            },
            fields: best.fields,
            sample: best.sample,
            candidates: rawCandidates.slice(0, 5)
        };
    }

    return null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
        if (msg && msg.type === 'resolveTarget') {
            const target = msg.target || '';
            let ip = '';
            
            if (target) {
                const r = await safeFetch('https://223.5.5.5/resolve?name=' + encodeURIComponent(target) + '&type=A');
                if (r.ok) {
                    try {
                        const j = JSON.parse(r.text);
                        const ans = (j && j.Answer) || [];
                        const a = ans.find(x => x.type === 1) || ans[0];
                        if (a) { 
                            ip = a.data; 
                        }
                    } catch(e) {
                        // DNS解析失败，保持ip为空
                    }
                }
            }
            
            sendResponse({ ip: ip });
            return;
        }

        if (msg && msg.type === 'queryVirusTotal') {
            const domain = msg.domain || '';
            const apiKey = msg.apiKey || '';
            
            try {
                let result = { source: 'virustotal', domain: domain };
                let debug = {
                    domain: domain,
                    apiKeyProvided: !!apiKey,
                    apiUsed: false,
                    apiStatus: 0,
                    apiResponseLength: 0,
                    apiResponseSample: '',
                    htmlLength: 0,
                    htmlSample: '',
                    error: null
                };
                
                // 优先使用API
                if (apiKey) {
                    const apiUrl = `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(domain)}`;
                    const apiRes = await safeFetch(apiUrl, {
                        headers: {
                            'x-apikey': apiKey,
                            'Accept': 'application/json'
                        }
                    });
                    
                    debug.apiUsed = true;
                    debug.apiStatus = apiRes.status;
                    debug.apiResponseLength = apiRes.text ? apiRes.text.length : 0;
                    debug.apiResponseSample = apiRes.text ? apiRes.text.substring(0, 500) : '';
                    
                    if (apiRes.ok && apiRes.text) {
                        try {
                            const apiData = JSON.parse(apiRes.text);
                            const data = apiData.data || {};
                            const attributes = data.attributes || {};
                            const lastAnalysisStats = attributes.last_analysis_stats || {};
                            const whois = attributes.whois || '';
                            
                            result.maliciousCount = lastAnalysisStats.malicious || 0;
                            result.totalEngines = (lastAnalysisStats.malicious || 0) + (lastAnalysisStats.undetected || 0) + (lastAnalysisStats.harmless || 0);
                            result.status = result.maliciousCount > 0 ? 'Malicious' : 'Clean';
                            
                            // 提取注册商信息
                            const registrarMatch = whois.match(/Registrar:\s*([^\n\r]+)/i);
                            if (registrarMatch) {
                                result.registrar = registrarMatch[1].trim();
                            }
                            
                            // 提取创建时间
                            const creationMatch = whois.match(/Creation Date:\s*([^\n\r]+)/i);
                            if (creationMatch) {
                                result.creationDate = creationMatch[1].trim();
                            }
                            
                            // 最后分析时间
                            if (attributes.last_analysis_date) {
                                result.lastAnalysis = new Date(attributes.last_analysis_date * 1000).toLocaleString();
                            }
                            
                            // 提取厂商检测结果
                            const lastAnalysisResults = attributes.last_analysis_results || {};
                            const allVendors = Object.entries(lastAnalysisResults).map(([name, data]) => ({
                                name: name,
                                result: data.result || 'Unknown'
                            }));
                            
                            // 按优先级排序：Malicious/Malware/Phishing > Clean > Unknown/Unrated
                            allVendors.sort((a, b) => {
                                const getPriority = (result) => {
                                    const resultLower = (result || '').toLowerCase();
                                    if (resultLower === 'malicious' || resultLower === 'malware' || resultLower === 'phishing') return 1;
                                    if (resultLower === 'clean') return 2;
                                    return 3; // Unknown, Unrated, 其他
                                };
                                return getPriority(a.result) - getPriority(b.result);
                            });
                            
                            result.vendors = allVendors; // 显示所有厂商
                            
                            result.debug = debug;
                            sendResponse(result);
                            return;
                        } catch (parseError) {
                            debug.error = 'API JSON parse error: ' + parseError.message;
                        }
                    }
                }
                
                // API失败或未提供API Key，回退到HTML解析
                const vtUrl = `https://www.virustotal.com/gui/domain/${encodeURIComponent(domain)}`;
                const rVt = await safeFetch(vtUrl, {
                    credentials: 'include',
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
                        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'Accept-Encoding': 'gzip, deflate, br',
                        'Referer': 'https://www.virustotal.com/'
                    }
                });
                
                debug.htmlLength = rVt.text ? rVt.text.length : 0;
                debug.htmlSample = rVt.text ? rVt.text.substring(0, 500) : '';
                
                if (rVt.ok && rVt.text) {
                    const html = rVt.text;
                    
                    // 尝试从HTML中提取数据
                    const maliciousMatch = html.match(/"malicious":\s*(\d+)/);
                    const totalMatch = html.match(/"total":\s*(\d+)/);
                    
                    if (maliciousMatch && totalMatch) {
                        result.maliciousCount = parseInt(maliciousMatch[1]);
                        result.totalEngines = parseInt(totalMatch[1]);
                        result.status = result.maliciousCount > 0 ? 'Malicious' : 'Clean';
                    }
                }
                
                result.debug = debug;
                sendResponse(result);
                return;
                
            } catch (error) {
                sendResponse({ 
                    source: 'virustotal', 
                    domain: domain, 
                    error: String(error),
                    debug: { error: String(error) }
                });
                return;
            }
        }

        if (msg && msg.type === 'queryAizhan') {
            const q = msg.query || '';
            const isRetry = msg.isRetry || false;
            
            try {
                const aizhanUrl = 'https://www.aizhan.com/cha/' + encodeURIComponent(q);
                let rAizhan = await safeFetch(aizhanUrl, { 
                    credentials: 'include',
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
                        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'Accept-Encoding': 'gzip, deflate, br',
                        'Referer': 'https://www.aizhan.com/'
                    }
                });
                
                if (!rAizhan.ok) { 
                    sendResponse({ 
                        source: 'aizhan', 
                        url: aizhanUrl, 
                        error: 'fetch_failed', 
                        debug: { 
                            aizhanUrl, 
                            aizhanStatus: rAizhan.status,
                            purpose: '获取备案信息'
                        } 
                    }); 
                    return; 
                }
                
                let html = rAizhan.text || '';
                
                function pick(reArr, text) {
                    text = text || html;
                    for (const re of reArr) { 
                        const m = text.match(re); 
                        if (m && m[1]) return m[1].trim(); 
                    }
                    return '';
                }

                function normalizeAizhanValue(value) {
                    const text = stripTags(value).trim();
                    if (!text || /^(?:[-\u2013\u2014]+|\/+|N\/A|null|undefined|\u6682\u65e0|\u65e0|\u672a\u77e5)$/i.test(text)) {
                        return '';
                    }
                    return text;
                }
                
                // 仅从明确节点提取主办单位，避免误抓其他标签文本
                let company = normalizeAizhanValue(pick([
                    /<span[^>]*id="icp_company"[^>]*>([^<]{1,100})</
                ]));
                
                // 如果提取失败且不是重试，尝试通过后台标签页访问以建立会话
                if (!company && !isRetry) {
                    // 创建后台标签页访问目标URL
                    await new Promise(resolve => {
                        chrome.tabs.create({ url: aizhanUrl, active: false }, (tab) => {
                            if (!tab) { resolve(); return; }
                            const tabId = tab.id;
                            let finished = false;
                            
                            // 清理函数
                            const cleanup = () => {
                                if (finished) return;
                                finished = true;
                                chrome.tabs.onUpdated.removeListener(listener);
                                chrome.tabs.remove(tabId).catch(() => {});
                                resolve();
                            };

                            // 超时保护 (8秒)
                            setTimeout(cleanup, 8000);

                            const listener = (tid, changeInfo) => {
                                if (tid === tabId && changeInfo.status === 'complete') {
                                    // 稍微等待一下JS执行和Cookie写入
                                    setTimeout(cleanup, 2000);
                                }
                            };
                            chrome.tabs.onUpdated.addListener(listener);
                        });
                    });
                    
                    // 重试获取
                    rAizhan = await safeFetch(aizhanUrl, { 
                        credentials: 'include',
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
                            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                            'Accept-Encoding': 'gzip, deflate, br',
                            'Referer': 'https://www.aizhan.com/'
                        }
                    });
                    html = rAizhan.text || '';
                    
                    // 再次提取
                    company = normalizeAizhanValue(pick([
                        /<span[^>]*id="icp_company"[^>]*>([^<]{1,100})</
                    ], html));
                }

                let icpNumber = pick([
                    /<a[^>]*id="icp_icp"[^>]*>([^<]{1,50})</,
                    /备案号[^<]*>([^<]{1,50})</,
                    /备案信息[^<]*备案号[^<]*>([^<]{1,50})</,
                    /([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-Z][0-9A-Z]{4,10}ICP备[0-9]{4,8}号[^<]*)/,
                    /许可证号[^<]*>([^<]{1,50})</
                ], html);
                
                let icpStatus = pick([
                    /<span[^>]*id="icp_type"[^>]*>([^<]{1,20})</,
                    /性质:\s*<span[^>]*>([^<]{1,20})</,
                    /性质[^<]*>([^<]{1,20})</,
                    /备案信息[^<]*性质[^<]*>([^<]{1,20})</,
                    /备案状态[^<]*>([^<]{1,20})</,
                    /状态[^<]*>([^<]{1,20})</
                ], html);
                
                icpNumber = normalizeAizhanValue(icpNumber);
                icpStatus = normalizeAizhanValue(icpStatus);

                const result = { 
                    source: 'aizhan', 
                    url: aizhanUrl, 
                    company, 
                    icpNumber, 
                    icpStatus, 
                    debug: {
                        aizhanUrl, 
                        aizhanStatus: rAizhan.status,
                        purpose: '获取备案信息',
                        extracted: {
                            company: company,
                            icpNumber: icpNumber,
                            icpStatus: icpStatus
                        }
                    } 
                };
                if (!company) {
                    result.error = 'company_not_found';
                    result.message = '\u7231\u7ad9\u83b7\u53d6\u4fe1\u606f\u5931\u8d25\uff0c\u8bf7\u624b\u52a8\u8bbf\u95ee';
                }
                sendResponse(result);
            } catch(e) { 
                sendResponse({ 
                    source: 'aizhan', 
                    url: '', 
                    error: String(e),
                    debug: {
                        purpose: '获取备案信息',
                        error: String(e)
                    }
                }); 
                return; 
            }
        }

        if (msg && msg.type === 'queryICP') {
            const q = String(msg.query || '').trim();
            const searchUrl = 'https://aiqicha.baidu.com/s?q=' + encodeURIComponent(q);

            const respondRestricted = (reason, debug) => {
                sendResponse({
                    source: 'aiqicha',
                    url: searchUrl,
                    error: 'aiqicha_restricted',
                    message: '\u7231\u4f01\u67e5\u9650\u5236\u4e86\u672c\u6b21\u67e5\u8be2\uff0c\u8bf7\u5148\u767b\u5f55',
                    restrictionReason: reason,
                    debug: debug
                });
            };

            const respondWithFields = (fields, url, debug, warning) => {
                const payload = {
                    source: 'aiqicha',
                    url: url || searchUrl,
                    company: fields.company || q,
                    legal: fields.legal || '',
                    capital: fields.capital || '',
                    phone: fields.phone || '',
                    email: fields.email || '',
                    debug: debug
                };
                if (warning) {
                    payload.warning = warning;
                    payload.message = '\u7231\u4f01\u67e5\u9650\u5236\u4e86\u672c\u6b21\u67e5\u8be2\uff0c\u8bf7\u5148\u767b\u5f55';
                }
                sendResponse(payload);
            };

            if (!q) {
                sendResponse({
                    source: 'aiqicha',
                    url: searchUrl,
                    error: 'invalid_query'
                });
                return;
            }

            try {
                const rSearch = await fetchAiqichaPage(searchUrl);
                const searchRestriction = getAiqichaRestrictionReason(rSearch);
                const searchDebug = {
                    searchUrl: { url: searchUrl, purpose: 'search company info' },
                    searchStatus: rSearch.status,
                    responseUrl: rSearch.url,
                    redirected: rSearch.redirected,
                    contentType: rSearch.contentType,
                    responseType: rSearch.responseType,
                    htmlSample: String(rSearch.text || '').substring(0, 1000)
                };

                if (searchRestriction) {
                    respondRestricted(searchRestriction, searchDebug);
                    return;
                }

                if (!rSearch.ok) {
                    sendResponse({
                        source: 'aiqicha',
                        url: searchUrl,
                        error: 'search_failed',
                        debug: searchDebug
                    });
                    return;
                }

                const html = rSearch.text || '';
                const searchHit = extractAiqichaSearchResult(html, q);
                const searchExtracted = extractAiqichaFields(html);
                const searchFields = mergeAiqichaFields(
                    searchHit && searchHit.fields,
                    searchExtracted,
                    q
                );
                let candidates = collectAiqichaCandidates(html, q);
                const selectedName = searchHit && searchHit.selected
                    ? searchHit.selected.name
                    : searchFields.company;
                const selectedPid = searchHit && searchHit.selected
                    ? String(searchHit.selected.pid || '')
                    : '';

                if (/^[A-Za-z0-9_-]{5,}$/.test(selectedPid)
                    && !candidates.some(candidate => candidate.path.includes(selectedPid))) {
                    candidates.push({
                        path: '/company_detail_' + selectedPid,
                        name: selectedName,
                        kind: 'pageData-pid',
                        score: scoreCompanyMatch(q, selectedName, '/company_detail_' + selectedPid)
                    });
                }

                const normalizedSelectedName = normalizeCompanyName(selectedName || q);
                candidates = candidates.map((candidate, index) => {
                    let selectionScore = candidate.score || 0;
                    const normalizedCandidateName = normalizeCompanyName(candidate.name);
                    if (selectedPid && candidate.path.includes(selectedPid)) selectionScore += 300;
                    if (normalizedSelectedName && normalizedCandidateName === normalizedSelectedName) {
                        selectionScore += 200;
                    } else {
                        selectionScore += scoreCompanyMatch(selectedName || q, candidate.name, candidate.path);
                    }
                    return { ...candidate, index: index, selectionScore: selectionScore };
                }).sort((a, b) => b.selectionScore - a.selectionScore);

                const selectionDebug = searchHit ? {
                    method: searchHit.selected.source,
                    candidateCount: searchHit.resultCount,
                    chosenIndex: searchHit.selected.index,
                    chosenPid: searchHit.selected.pid,
                    chosenName: searchHit.selected.name,
                    chosenScore: searchHit.selected.score
                } : {
                    method: 'html-candidates',
                    candidateCount: candidates.length,
                    chosenName: candidates[0] ? candidates[0].name : ''
                };

                if (!candidates.length) {
                    if (hasAiqichaDetailData(searchFields)) {
                        respondWithFields(searchFields, searchUrl, {
                            ...searchDebug,
                            selection: { ...selectionDebug, detailMethod: 'search-page-only' },
                            extracted: searchFields
                        });
                        return;
                    }

                    const loginState = getAiqichaLoginState(html);
                    if (loginState === false) {
                        respondRestricted('login_required', {
                            ...searchDebug,
                            loginState: loginState,
                            selection: selectionDebug,
                            extracted: searchFields
                        });
                        return;
                    }

                    if (loginState === true && looksLikeAiqichaNoResults(html)) {
                        sendResponse({
                            source: 'aiqicha',
                            url: searchUrl,
                            error: 'not_found',
                            debug: {
                                ...searchDebug,
                                loginState: loginState,
                                selection: selectionDebug,
                                extracted: searchFields
                            }
                        });
                        return;
                    }

                    respondRestricted('session_required', {
                        ...searchDebug,
                        loginState: loginState,
                        selection: selectionDebug,
                        extracted: searchFields
                    });
                    return;
                }

                const tried = [];
                const maxAttempts = Math.min(candidates.length, 5);
                for (let i = 0; i < maxAttempts; i++) {
                    const candidate = candidates[i];
                    let detailUrl;
                    try {
                        detailUrl = new URL(candidate.path, 'https://aiqicha.baidu.com/').href;
                    } catch (e) {
                        continue;
                    }
                    if (!/^https:\/\/aiqicha\.baidu\.com\//i.test(detailUrl)) continue;

                    const rDetail = await fetchAiqichaPage(detailUrl);
                    const detailRestriction = getAiqichaRestrictionReason(rDetail);
                    const detailHtml = rDetail.text || '';
                    const extracted = detailRestriction ? {} : extractAiqichaFields(detailHtml);
                    const mergedFields = mergeAiqichaFields(extracted, searchFields, candidate.name || q);

                    tried.push({
                        path: candidate.path,
                        name: candidate.name,
                        score: candidate.selectionScore,
                        status: rDetail.status,
                        ok: rDetail.ok,
                        responseUrl: rDetail.url,
                        restrictionReason: detailRestriction,
                        extracted: extracted,
                        htmlSample: detailHtml.substring(0, 1000)
                    });

                    if (!detailRestriction && rDetail.ok && hasAiqichaDetailData(mergedFields)) {
                        respondWithFields(mergedFields, detailUrl, {
                            ...searchDebug,
                            selection: {
                                ...selectionDebug,
                                detailMethod: 'candidate-detail',
                                chosenDetailIndex: i,
                                chosenPath: candidate.path,
                                chosenName: candidate.name,
                                chosenScore: candidate.selectionScore
                            },
                            candidates: candidates.slice(0, 5),
                            tried: tried,
                            extracted: mergedFields
                        });
                        return;
                    }
                }

                const restrictionAttempt = tried.find(attempt => attempt.restrictionReason);
                if (hasAiqichaDetailData(searchFields)) {
                    respondWithFields(searchFields, searchUrl, {
                        ...searchDebug,
                        selection: { ...selectionDebug, detailMethod: 'search-page-fallback' },
                        candidates: candidates.slice(0, 5),
                        tried: tried,
                        extracted: searchFields
                    }, restrictionAttempt ? 'aiqicha_restricted' : '');
                    return;
                }

                if (restrictionAttempt || tried.some(attempt => attempt.ok && !hasAiqichaDetailData(attempt.extracted))) {
                    respondRestricted(
                        restrictionAttempt ? restrictionAttempt.restrictionReason : 'session_required',
                        {
                            ...searchDebug,
                            selection: selectionDebug,
                            candidates: candidates.slice(0, 5),
                            tried: tried,
                            extracted: searchFields
                        }
                    );
                    return;
                }

                sendResponse({
                    source: 'aiqicha',
                    url: searchUrl,
                    error: 'detail_failed',
                    debug: {
                        ...searchDebug,
                        selection: selectionDebug,
                        candidates: candidates.slice(0, 5),
                        tried: tried,
                        extracted: searchFields
                    }
                });
                return;
            } catch(e) {
                sendResponse({
                    source: 'aiqicha',
                    url: searchUrl,
                    error: String(e),
                    debug: {
                        purpose: 'get company info',
                        error: String(e)
                    }
                });
                return;
            }
        }
        sendResponse({});
    })();
    return true;
});

