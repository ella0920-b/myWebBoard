// 추가 기능: 댓글 알림 표시, 읽음 처리, 해당 댓글로 이동
(() => {
    const root = document.getElementById('suonAlerts');
    if (!root) return;
    root.innerHTML = `
        <button type="button" class="bell" aria-label="댓글 알림" aria-expanded="false" aria-controls="alertBox">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 9a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8M10 20a2.3 2.3 0 0 0 4 0M12 2v1"/>
            </svg>
            <span class="bell-count" hidden></span>
        </button>
        <section id="alertBox" aria-label="댓글 알림 목록" hidden>
            <div class="alert-top"><strong>알림</strong><button type="button" disabled>모두 읽음</button></div>
            <div class="alert-status" role="status">알림을 불러오는 중입니다.</div>
            <div class="alert-items"></div>
        </section>`;
    const bell = root.querySelector('.bell');
    const badge = root.querySelector('.bell-count');
    const panel = root.querySelector('section');
    const readAll = root.querySelector('.alert-top button');
    const status = root.querySelector('.alert-status');
    const items = root.querySelector('.alert-items');
    let version = 0;
    let last = '';
    let busy = false;

    async function request(path = '', method = 'GET') {
        const response = await fetch('/board/notifications' + path, {method, cache:'no-store'});
        if (response.redirected) {
            location.replace('/users/login');
            throw new Error('로그인이 필요합니다.');
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || '알림 처리 오류');
        return data;
    }

    function render(data) {
        const {unread} = data;
        badge.hidden = unread === 0;
        badge.textContent = unread > 99 ? '99+' : String(unread);
        bell.setAttribute('aria-label', '댓글 알림, 읽지 않은 알림 ' + unread + '개');
        readAll.disabled = !unread;
        status.textContent = data.items.length ? '' : '아직 받은 알림이 없어요.';
        const key = JSON.stringify(data.items);
        if (key === last) return;
        last = key;
        items.replaceChildren();
        for (const entry of data.items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'alert-row' + (Number(entry.is_read) ? '' : ' unread');
            button.dataset.id = entry.idx;
            const text = document.createElement('strong');
            text.textContent = entry.sender_id + '님이 댓글을 남겼습니다.';
            const title = document.createElement('span');
            title.textContent = entry.title;
            const preview = document.createElement('span');
            preview.textContent = entry.preview;
            const date = document.createElement('time');
            date.textContent = entry.created;
            button.append(text, title, preview, date);
            items.append(button);
        }
    }

    async function refresh() {
        if (busy || document.hidden) return;
        const token = ++version;
        try {
            const data = await request();
            if (token === version) render(data);
        } catch {
            if (token === version) status.textContent = '알림을 불러오지 못했어요. 잠시 후 다시 열어 주세요.';
        }
    }

    function toggle(open) {
        panel.hidden = !open;
        bell.setAttribute('aria-expanded', String(open));
        if (open) refresh();
    }

    async function mark(id) {
        if (busy) return;
        busy = true;
        version++;
        try {
            if (id) {
                const result = await request('/' + id + '/read', 'POST');
                const query = new URLSearchParams(root.dataset.query);
                query.set('page', root.dataset.page);
                location.assign('/board/view/' + result.board_idx + '?' + query + '#comment-' + result.comment_idx);
                return;
            }
            await request('/read-all', 'POST');
        } catch (err) {
            alert(err.message);
        } finally {
            busy = false;
        }
        refresh();
    }

    bell.addEventListener('click', () => toggle(panel.hidden));
    readAll.addEventListener('click', () => mark());
    items.addEventListener('click', e => {
        const button = e.target.closest('button[data-id]');
        if (button) mark(button.dataset.id);
    });
    document.addEventListener('click', e => {
        if (!root.contains(e.target)) toggle(false);
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !panel.hidden) {
            toggle(false);
            bell.focus();
        }
    });
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    setInterval(refresh, 15000);
    refresh();
})();
