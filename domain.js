function getDomainTarget(value) {
    const input = String(value || '').trim();
    if (!input || /[\s\\]/.test(input)) return null;

    try {
        const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
        const url = new URL(hasScheme ? input : 'https://' + input);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
        const hostname = url.hostname.replace(/\.$/, '');
        if (hostname.length > 253 || !hostname.split('.').every(
            label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)
        )) return null;
        const parsed = globalThis.tldts.parse(hostname, { extractHostname: false });
        return parsed.isIcann && parsed.domain ? { hostname, registeredDomain: parsed.domain } : null;
    } catch {
        return null;
    }
}
