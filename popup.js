document.addEventListener('DOMContentLoaded', function() {
    // DOM元素引用
    var queryInput = document.getElementById('query');
    var searchBtn = document.getElementById('btn-search');
    var topInput = document.getElementById('top-query');
    var companyEl = document.getElementById('card-company');
    var hostKvEl = document.getElementById('kv-host');
    var ipKvEl = document.getElementById('kv-ip');
    var legalEl = document.getElementById('card-legal');
    var capitalEl = document.getElementById('card-capital');
    var phoneEl = document.getElementById('card-phone');
    var emailEl = document.getElementById('card-email');
    var aiqichaStatusEl = document.getElementById('aiqicha-status');
    var icpLookupStatusEl = document.getElementById('icp-lookup-status');
    var icpCompanyEl = document.getElementById('card-icp-company');
    var icpNumberEl = document.getElementById('card-icp-number');
    var icpStatusEl = document.getElementById('card-icp-status');
    var debugBox = document.getElementById('debug');
    var debugToggle = document.getElementById('debug-toggle');
    var themeBtn = document.getElementById('btn-theme');
    var settingsBtn = document.getElementById('btn-settings');
    
    // VT 页面的元素
    var vtScoreEl = document.getElementById('vt-score');
    var vtTotalEnginesEl = document.getElementById('vt-total-engines');
    var vtMaliciousCountEl = document.getElementById('vt-malicious-count');
    var vtStatusEl = document.getElementById('vt-status');
    var vtVendorsEl = document.getElementById('vt-vendors');
    var vtDebugBox = document.getElementById('vt-debug');
    var vtDebugToggle = document.getElementById('vt-debug-toggle');
    
    
    // 设置弹窗元素
    var settingsModal = document.getElementById('settings-modal');
    var closeSettingsBtn = document.getElementById('btn-close-settings');
    var vtApiKeyInput = document.getElementById('vt-api-key');
    var saveVtKeyBtn = document.getElementById('btn-save-vt-key');
    var clearVtKeyBtn = document.getElementById('btn-clear-vt-key');
    var vtApiKeyStatus = document.getElementById('vt-api-key-status');

    // 工具函数
    function setText(el, text) { 
        el.textContent = text || '-'; 
        el.classList.toggle('muted', !text); 
    }

    function setLoading(el, text) {
        el.textContent = text || '正在获取中...';
        el.classList.remove('muted');
    }
    
    function decodeUnicode(str) {
        try {
            if (!str) return '';
            return str.replace(/\\u([0-9a-fA-F]{4})/g, function(_, g) {
                try { 
                    return String.fromCharCode(parseInt(g, 16)); 
                } catch(e) { 
                    return _; 
                }
            });
        } catch(e) { 
            return str || ''; 
        }
    }

    function normalizeFetchedValue(value) {
        var text = decodeUnicode(String(value || '')).trim();
        if (!text || /^(?:[-\u2013\u2014]+|\/+|N\/A|null|undefined|\u6682\u65e0|\u65e0|\u672a\u77e5)$/i.test(text)) {
            return '';
        }
        return text;
    }
    
    function formatCapital(raw) {
        var text = normalizeFetchedValue(raw);
        var match = text.match(/^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(万|亿)?\s*元(?:人民币)?$/);
        if (!match) return text;

        var integer = match[1].replace(/,/g, '');
        var fraction = match[2] ? match[2].slice(1) : '';
        var digits = integer + fraction;
        var point = integer.length + (match[3] === '亿' ? 4 : match[3] === '万' ? 0 : -4);
        var whole = point > 0 ? digits.slice(0, point).padEnd(point, '0') : '0';
        var decimal = (point > 0 ? digits.slice(point) : '0'.repeat(-point) + digits).replace(/0+$/, '');
        whole = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return whole + (decimal ? '.' + decimal : '') + ' 万元';
    }

    function setAiqichaStatus(message, loginUrl) {
        if (!aiqichaStatusEl) return;
        aiqichaStatusEl.replaceChildren();
        aiqichaStatusEl.hidden = !message;
        if (!message) return;

        aiqichaStatusEl.appendChild(document.createTextNode(message + ' '));
        if (loginUrl) {
            var loginLink = document.createElement('a');
            loginLink.className = 'aiqicha-login-link';
            loginLink.href = loginUrl;
            loginLink.target = '_blank';
            loginLink.rel = 'noopener noreferrer';
            loginLink.textContent = '\u7231\u4f01\u67e5\u767b\u5f55';
            aiqichaStatusEl.appendChild(loginLink);
        }
    }

    function setIcpLookupStatus(message, queryUrl) {
        if (!icpLookupStatusEl) return;
        icpLookupStatusEl.replaceChildren();
        icpLookupStatusEl.hidden = !message;
        if (!message) return;

        icpLookupStatusEl.appendChild(document.createTextNode(message + ' '));
        var queryLink = document.createElement('a');
        queryLink.className = 'icp-query-link';
        queryLink.href = /^https:\/\/beian\.tianyancha\.com\/(?:search\/[a-z0-9.-]+|i[a-z0-9]+)$/i.test(queryUrl || '')
            ? queryUrl
            : 'https://beian.tianyancha.com/';
        queryLink.target = '_blank';
        queryLink.rel = 'noopener noreferrer';
        queryLink.textContent = '天眼查备案查询';
        icpLookupStatusEl.appendChild(queryLink);
    }

    function renderAiqichaResult(result) {
        result = result || {};
        if (result.company) setText(companyEl, decodeUnicode(result.company));
        setText(legalEl, result.legal ? decodeUnicode(result.legal) : '');
        setText(capitalEl, result.capital ? formatCapital(result.capital) : '');
        setText(phoneEl, result.phone || '');
        setText(emailEl, result.email || '');

        if (result.error === 'aiqicha_restricted' || result.warning === 'aiqicha_restricted') {
            var loginUrl = /^https:\/\/aiqicha\.baidu\.com\//i.test(result.url || '')
                ? result.url
                : 'https://aiqicha.baidu.com/';
            setAiqichaStatus(
                result.message || '\u7231\u4f01\u67e5\u9650\u5236\u4e86\u672c\u6b21\u67e5\u8be2\uff0c\u8bf7\u5148\u767b\u5f55',
                loginUrl
            );
        } else if (result.error === 'not_found') {
            setAiqichaStatus('\u672a\u67e5\u8be2\u5230\u4f01\u4e1a\u4fe1\u606f');
        } else if (result.error === 'ambiguous_company') {
            setAiqichaStatus('查到多家同名企业，请在爱企查核对');
        } else if (result.error === 'detail_unavailable') {
            setAiqichaStatus('已匹配企业，暂未获取到可核验的详细信息');
        } else if (result.error) {
            setAiqichaStatus('\u7231\u4f01\u67e5\u4fe1\u606f\u83b7\u53d6\u5931\u8d25');
        } else {
            setAiqichaStatus('');
        }
    }

    function getActiveHost(cb) {
        chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
            try {
                var url = new URL((tabs[0] && tabs[0].url) || "");
                cb(url.hostname || '');
            } catch(e) { 
                cb(''); 
            }
        });
    }

    async function resolveTarget(host) {
        return await chrome.runtime.sendMessage({ type: 'resolveTarget', target: host });
    }

    async function queryICP(q) {
        return await chrome.runtime.sendMessage({ type: 'queryICP', query: q });
    }

    async function queryDomainIcp(q) {
        return await chrome.runtime.sendMessage({ type: 'queryTianyanchaIcp', query: q });
    }

    async function queryVirusTotal(domain, apiKey) {
        return await chrome.runtime.sendMessage({ type: 'queryVirusTotal', domain: domain, apiKey });
    }

    function mergeDebugText(existingText, patch) {
        if (existingText && existingText.trim()) {
            try {
                return JSON.stringify({ ...JSON.parse(existingText), ...patch }, null, 2);
            } catch (e) {}
        }
        return JSON.stringify(patch, null, 2);
    }

    function showDebugPatch(patch) {
        if (!debugBox || !debugToggle) return;
        debugToggle.style.display = 'flex';
        debugBox.textContent = mergeDebugText(debugBox.textContent, patch);
    }


    var refreshId = 0;
    var currentDomain = '';
    var activeView = 'domain-info';
    var virusTotalRequestId = 0;

    function loadCompanyDetails(company, requestId, isManualCompanySearch = false) {
        function render(result) {
            if (isManualCompanySearch && !result.company) setText(companyEl, '');
            renderAiqichaResult(result);
        }
        queryICP(company).then(function(result) {
            if (requestId !== refreshId) return;
            render(result || { error: 'empty_response' });
            if (result && result.debug) showDebugPatch({ aiqicha: result.debug });
        }).catch(function(error) {
            if (requestId !== refreshId) return;
            render({ error: 'request_failed' });
            showDebugPatch({ aiqichaError: String(error) });
        });
    }

    function refresh(allowCompanySearch) {
        var requestId = ++refreshId;
        var q = queryInput.value.trim();
        var target = getDomainTarget(q);
        currentDomain = target ? target.hostname : '';
        
        // 清空显示
        setText(hostKvEl, currentDomain);
        setLoading(ipKvEl);
        setLoading(companyEl);
        setLoading(legalEl);
        setLoading(capitalEl);
        setLoading(phoneEl);
        setLoading(emailEl);
        setLoading(icpCompanyEl);
        setAiqichaStatus('');
        setIcpLookupStatus('');
        setLoading(icpNumberEl);
        setLoading(icpStatusEl);
        
        if (debugBox) { 
            debugBox.style.display = 'none'; 
            debugBox.textContent = ''; 
        }
        if (debugToggle) {
            debugToggle.style.display = 'none';
            debugToggle.classList.remove('expanded');
        }

        if (activeView === 'security-check') loadVirusTotalData(currentDomain);
        if (!target) {
            setText(ipKvEl, '');
            setText(icpCompanyEl, '');
            setText(icpNumberEl, '');
            setText(icpStatusEl, '');

            // A manual free-text search can be a company name.
            if (allowCompanySearch && q && !/[/:\\@?#]/.test(q) && !/\.[a-z0-9-]+\.?$/i.test(q)) {
                loadCompanyDetails(q, requestId, true);
            } else {
                setText(companyEl, '');
                renderAiqichaResult(null);
                if (allowCompanySearch) setAiqichaStatus('请输入有效域名或企业全称');
            }
            return;
        }

        // 获取IP地址
        resolveTarget(currentDomain).then(function(r) {
            if (requestId !== refreshId) return;
            setText(ipKvEl, (r && r.ip) || '未获取到');
        }).catch(function() {
            if (requestId !== refreshId) return;
            setText(ipKvEl, '未获取到');
        });

        queryDomainIcp(currentDomain).catch(function(error) {
            return { error: 'request_failed', debug: { error: String(error) } };
        }).then(function(r) {
            if (requestId !== refreshId) return;
            r = r || {};
            var company = normalizeFetchedValue(r.company);
            var icpNumber = normalizeFetchedValue(r.icpNumber);
            var icpStatus = normalizeFetchedValue(r.icpStatus);
            setText(icpCompanyEl, company);
            setText(companyEl, company);
            setText(icpNumberEl, icpNumber);
            setText(icpStatusEl, icpStatus);

            if (r.debug) showDebugPatch({ tianyancha: r.debug });

            if (r.error || !company) {
                renderAiqichaResult(null);
                if (r.error === 'invalid_domain') return;

                var message = '天眼查获取备案信息失败，请手动访问';
                if (r.error === 'not_found') message = '天眼查未查到备案记录，可手动核对';
                if (icpNumber && !company) message = '未获取到备案主办单位，请手动核对';
                setIcpLookupStatus(message, r.url);
                return;
            }

            if (icpNumber && !icpStatus) {
                setIcpLookupStatus('未获取到备案主体性质，可手动核对', r.detailUrl || r.url);
            }

            if (!r.canLookupCompany) {
                renderAiqichaResult(null);
                return;
            }

            loadCompanyDetails(company, requestId);
        });
    }

    // ???
    getActiveHost(function(host) {
        queryInput.value = host || '';
        if (queryInput && queryInput.style.display !== 'none') { 
        queryInput.select();
        }
        if (host) { 
            refresh(); 
        }
    });
    
    // 搜索按钮事件
    if (searchBtn) {
        searchBtn.addEventListener('click', function() {
            if (topInput && topInput.style.display === 'none') {
                topInput.style.display = 'block';
                searchBtn.style.display = 'none';
                topInput.value = queryInput.value;
                topInput.focus();
                topInput.select();
                return;
            }
            if (topInput) { 
                queryInput.value = topInput.value.trim(); 
            }
            refresh(true);
        });
    }
    
    // 顶部搜索输入框事件
    if (topInput) {
        topInput.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' && !e.isComposing) {
                queryInput.value = topInput.value.trim();
                refresh(true);
            } else if (e.key === 'Escape') {
                topInput.style.display = 'none';
                searchBtn.style.display = '';
            }
        });
        
        topInput.addEventListener('blur', function() {
            topInput.style.display = 'none';
            searchBtn.style.display = '';
        });
    }
    
    // 主输入框事件
    if (queryInput) { 
        queryInput.addEventListener('keydown', function(e) { 
            if (e.key === 'Enter' && !e.isComposing) {
                refresh(true);
            } 
        }); 
    }
    
    // 主题切换功能
    const themes = ['default', 'dark', 'tech', 'nature', 'dream', 'vibrant'];
    let currentThemeIndex = 0;
    
    // 从存储中恢复主题
    chrome.storage.local.get(['theme'], function(result) {
        if (result.theme) {
            const savedIndex = themes.indexOf(result.theme);
            if (savedIndex !== -1) {
                currentThemeIndex = savedIndex;
                applyTheme(result.theme);
            }
        }
    });
    
    function applyTheme(themeName) {
        // 移除所有主题类
        document.body.classList.remove('theme-dark', 'theme-tech', 'theme-nature', 'theme-dream', 'theme-vibrant');
        
        // 添加新主题类
        if (themeName !== 'default') {
            document.body.classList.add('theme-' + themeName);
        }
        
        // 保存到存储
        chrome.storage.local.set({theme: themeName});
    }
    
    // 主题切换按钮事件
    if (themeBtn) {
        themeBtn.addEventListener('click', function() {
            currentThemeIndex = (currentThemeIndex + 1) % themes.length;
            const newTheme = themes[currentThemeIndex];
            applyTheme(newTheme);
            
            // 更新按钮图标
            const icons = ['🎨', '🌙', '💻', '🌿', '✨', '🔥'];
            themeBtn.textContent = icons[currentThemeIndex];
        });
    }
    
    // 调试信息切换事件
    if (debugToggle) {
        debugToggle.addEventListener('click', function() {
            const isExpanded = debugToggle.classList.contains('expanded');
            if (isExpanded) {
                debugToggle.classList.remove('expanded');
                debugBox.style.display = 'none';
            } else {
                debugToggle.classList.add('expanded');
                debugBox.style.display = 'block';
            }
        });
    }

    // 标签页切换
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    tabButtons.forEach(function(button){
        button.addEventListener('click', function(){
            const target = this.getAttribute('data-tab');
            const previousView = activeView;
            activeView = target;
            tabButtons.forEach(b=>b.classList.remove('active'));
            tabContents.forEach(c=>c.classList.remove('active'));
            this.classList.add('active');
            document.getElementById('tab-' + target).classList.add('active');
            
            
            if (target === 'security-check' && previousView !== target) {
                loadVirusTotalData(currentDomain);
            } else if (target !== 'security-check') {
                virusTotalRequestId++;
            }
        });
    });

    function setVirusTotalMessage(className, text) {
        var message = document.createElement('div');
        message.className = className;
        message.textContent = text;
        vtVendorsEl.replaceChildren(message);
    }

    function resetVirusTotal() {
        setText(vtScoreEl, '');
        setText(vtTotalEnginesEl, '');
        setText(vtMaliciousCountEl, '');
        setText(vtStatusEl, '');
        vtScoreEl.closest('.score-circle').style.background = '';
        vtMaliciousCountEl.style.color = '';
        vtStatusEl.style.color = '';
        vtDebugToggle.style.display = 'none';
        vtDebugToggle.classList.remove('expanded');
        vtDebugBox.style.display = 'none';
        vtDebugBox.textContent = '';
    }

    const virusTotalVendorStyles = {
        malicious: ['malicious', 'Malicious'],
        suspicious: ['suspicious', 'Suspicious'],
        harmless: ['clean', 'Clean'],
        undetected: ['unrated', 'Unrated'],
        timeout: ['unrated', 'Timeout'],
        'confirmed-timeout': ['unrated', 'Timeout'],
        failure: ['unrated', 'Failed'],
        'type-unsupported': ['unrated', 'Unsupported']
    };

    function renderVirusTotalVendors(vendors) {
        if (!vendors.length) {
            setVirusTotalMessage('no-data', '暂无检测结果');
            return;
        }
        const rows = vendors.map(vendor => {
            const [style, label] = virusTotalVendorStyles[vendor.category] || ['unrated', 'Unrated'];
            const item = document.createElement('div');
            const name = document.createElement('span');
            const verdict = document.createElement('span');
            item.className = 'vendor-item';
            name.className = 'vendor-name';
            name.textContent = vendor.name;
            verdict.className = 'vendor-result ' + style;
            verdict.textContent = vendor.result && (style === 'malicious' || style === 'suspicious')
                ? label + ' · ' + vendor.result
                : label;
            item.append(name, verdict);
            return item;
        });
        vtVendorsEl.replaceChildren(...rows);
    }

    const virusTotalMessages = {
        missing_key: ['error vt-api-key-warning', '您还未配置VirusTotal API Key', '未配置'],
        invalid_key: ['error', 'VirusTotal API Key 无效，请检查设置', '查询失败'],
        access_denied: ['error', 'VirusTotal 拒绝访问，请检查 API Key 权限', '查询失败'],
        rate_limited: ['error', 'VirusTotal 查询次数已达上限，请稍后再试', '已限流'],
        no_data: ['no-data', 'VirusTotal 暂无可用的检测数据', '无检测数据'],
        request_failed: ['error', '未能获取VirusTotal数据，请稍后再试', '查询失败']
    };

    function showVirusTotalError(error) {
        const [className, message, status] = virusTotalMessages[error] || virusTotalMessages.request_failed;
        setVirusTotalMessage(className, message);
        setText(vtStatusEl, status);
    }

    function renderVirusTotalReport(result) {
        const score = Math.round((1 - (result.maliciousCount + result.suspiciousCount) / result.ratedEngines) * 100);
        const statusColors = {
            Malicious: ['var(--error-color)', '#dc3545'],
            Suspicious: ['var(--warning-color)', '#ffc107'],
            Clean: ['var(--success-color)', '#28a745']
        };
        const color = statusColors[result.status];

        setText(vtTotalEnginesEl, String(result.totalEngines));
        setText(vtMaliciousCountEl, String(result.maliciousCount));
        setText(vtStatusEl, result.status);
        // Undetected reports have no engine confirming the domain as harmless.
        if (result.status !== 'Undetected') setText(vtScoreEl, score + '%');
        if (color) {
            vtScoreEl.closest('.score-circle').style.background = 'linear-gradient(135deg, ' + color.join(', ') + ')';
            vtStatusEl.style.color = color[0];
        }
        if (result.maliciousCount > 0) vtMaliciousCountEl.style.color = 'var(--error-color)';
        renderVirusTotalVendors(result.vendors || []);
    }

    function loadVirusTotalData(domain) {
        const requestId = ++virusTotalRequestId;
        resetVirusTotal();
        if (!domain) {
            setVirusTotalMessage('no-data', '请输入有效域名以查看安全检测');
            return;
        }

        setLoading(vtStatusEl, '正在查询...');
        setVirusTotalMessage('loading', '正在加载检测结果...');
        chrome.storage.local.get(['vtApiKey'], function(result) {
            if (requestId !== virusTotalRequestId) return;
            const apiKey = (result && result.vtApiKey) || '';
            if (!apiKey) {
                showVirusTotalError('missing_key');
                return;
            }

            queryVirusTotal(domain, apiKey).then(function(report) {
                if (requestId !== virusTotalRequestId) return;
                if (report && report.debug) {
                    vtDebugToggle.style.display = 'flex';
                    vtDebugBox.textContent = JSON.stringify({ virustotal: report.debug }, null, 2);
                }
                if (!report || report.source !== 'virustotal' || report.error) {
                    if (report?.error === 'no_data' && report.totalEngines) {
                        setText(vtTotalEnginesEl, String(report.totalEngines));
                        renderVirusTotalVendors(report.vendors || []);
                        setText(vtStatusEl, '无检测数据');
                    } else {
                        showVirusTotalError(report?.error);
                    }
                    return;
                }
                if (!Number.isFinite(report.ratedEngines) || report.ratedEngines <= 0) {
                    showVirusTotalError('no_data');
                    return;
                }
                renderVirusTotalReport(report);
            }).catch(function() {
                if (requestId !== virusTotalRequestId) return;
                resetVirusTotal();
                showVirusTotalError('request_failed');
            });
        });
    }


    // VT 调试信息收起展开
    if (vtDebugToggle) {
        vtDebugToggle.addEventListener('click', function(){
            const open = vtDebugToggle.classList.contains('expanded');
            if (open) { vtDebugToggle.classList.remove('expanded'); vtDebugBox.style.display='none'; }
            else { vtDebugToggle.classList.add('expanded'); vtDebugBox.style.display='block'; }
        });
    }


    // 设置弹窗相关功能
    if (settingsBtn) {
        settingsBtn.addEventListener('click', function(){
            settingsModal.style.display = 'block';
            loadApiKey();
        });
    }

    if (closeSettingsBtn) {
        closeSettingsBtn.addEventListener('click', function(){
            settingsModal.style.display = 'none';
        });
    }

    // 点击弹窗外部关闭
    if (settingsModal) {
        settingsModal.addEventListener('click', function(e){
            if (e.target === settingsModal) {
                settingsModal.style.display = 'none';
            }
        });
    }

    // 保存API Key
    if (saveVtKeyBtn) {
        saveVtKeyBtn.addEventListener('click', function(){
            const apiKey = vtApiKeyInput.value.trim();
            if (apiKey) {
                chrome.storage.local.set({vtApiKey: apiKey}, function(){
                    if (chrome.runtime.lastError) {
                        vtApiKeyStatus.textContent = 'API Key 保存失败';
                        vtApiKeyStatus.className = 'api-key-status error';
                        return;
                    }
                    vtApiKeyStatus.textContent = 'API Key 保存成功！';
                    vtApiKeyStatus.className = 'api-key-status set';
                    if (activeView === 'security-check') loadVirusTotalData(currentDomain);
                });
            } else {
                vtApiKeyStatus.textContent = '请输入有效的API Key';
                vtApiKeyStatus.className = 'api-key-status error';
            }
        });
    }

    // 清除API Key
    if (clearVtKeyBtn) {
        clearVtKeyBtn.addEventListener('click', function(){
            chrome.storage.local.remove(['vtApiKey'], function(){
                if (chrome.runtime.lastError) {
                    vtApiKeyStatus.textContent = 'API Key 清除失败';
                    vtApiKeyStatus.className = 'api-key-status error';
                    return;
                }
                vtApiKeyInput.value = '';
                vtApiKeyStatus.textContent = 'API Key 已清除';
                vtApiKeyStatus.className = 'api-key-status';
                if (activeView === 'security-check') loadVirusTotalData(currentDomain);
            });
        });
    }

    // 加载API Key
    function loadApiKey() {
        chrome.storage.local.get(['vtApiKey'], function(result){
            if (result.vtApiKey) {
                vtApiKeyInput.value = result.vtApiKey;
                vtApiKeyStatus.textContent = 'API Key 已设置';
                vtApiKeyStatus.className = 'api-key-status set';
            } else {
                vtApiKeyInput.value = '';
                vtApiKeyStatus.textContent = '未设置API Key';
                vtApiKeyStatus.className = 'api-key-status';
            }
        });
    }
});
