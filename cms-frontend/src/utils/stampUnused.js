// "NOT IN USE" across every page of a generated document (v1.98.0)
export const stampUnused = (html) => {
    const css = `<style>.cms-unused{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:9999}
        .cms-unused span{transform:rotate(-32deg);font:800 74px/1 Arial,sans-serif;letter-spacing:6px;color:rgba(185,28,28,.22);border:8px solid rgba(185,28,28,.22);border-radius:14px;padding:14px 30px;white-space:nowrap}</style>`;
    const mark = '<div class="cms-unused"><span>NOT IN USE</span></div>';
    return html.includes('</body>') ? html.replace('</body>', `${css}${mark}</body>`) : html + css + mark;
};
