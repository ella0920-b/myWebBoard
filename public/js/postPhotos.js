(() => {
    const form = document.getElementById('boardForm');
    const title = form.elements.namedItem('title');
    const content = form.elements.namedItem('content');
    const picker = document.getElementById('picker');
    const add = document.getElementById('addPhoto');
    const preview = document.getElementById('preview');
    const count = document.getElementById('photoCount');
    const error = document.getElementById('photoError');
    const existing = [...preview.children];
    const removed = new Set();
    const selected = new Map();
    let saving = false;
    let leaving = false;

    function refresh() {
        const total = existing.length - removed.size + selected.size;
        count.textContent = total + ' / 5';
        add.disabled = total >= 5;
    }

    function discard(item) {
        URL.revokeObjectURL(item.querySelector('img').src);
        selected.delete(item);
        item.remove();
    }

    add.onclick = () => picker.click();
    picker.onchange = () => {
        const files = [...picker.files];
        picker.value = '';
        if (existing.length - removed.size + selected.size + files.length > 5) {
            error.textContent = '기존 사진을 포함해 최대 5장까지 첨부할 수 있어요.';
            return;
        }
        if (files.some(f => !['image/jpeg','image/png','image/webp'].includes(f.type)
            || !f.size || f.size > 5 * 1024 * 1024)) {
            error.textContent = '장당 5MB 이하의 JPG, PNG, WEBP 사진만 선택해 주세요.';
            return;
        }
        error.textContent = '';
        for (const file of files) {
            const item = document.createElement('div');
            item.className = 'photo-thumb';
            const image = document.createElement('img');
            image.src = URL.createObjectURL(file);
            image.alt = file.name;
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '×';
            button.setAttribute('aria-label', file.name + ' 삭제');
            item.append(image, button);
            selected.set(item, file);
            preview.append(item);
        }
        refresh();
    };

    preview.onclick = event => {
        const button = event.target.closest('button');
        if (!button) return;
        const item = button.parentElement;
        if (item.dataset.id) {
            removed.add(item.dataset.id);
            item.hidden = true;
        } else discard(item);
        error.textContent = '';
        refresh();
    };
    refresh();

    const dialog = document.createElement('dialog');
    dialog.className = 'photo-confirm';
    dialog.innerHTML = '<h2>작성 중인 내용이 있습니다.</h2><p></p><div><button type="button" class="btn pale">계속 작성하기</button> <button type="button" class="btn"></button></div>';
    document.body.append(dialog);
    const [stay, proceed] = dialog.querySelectorAll('button');
    stay.onclick = () => dialog.close();

    function changed() {
        return title.value !== title.defaultValue ||
            content.value !== content.defaultValue.replace(/\r\n?/g, '\n') ||
            removed.size > 0 || selected.size > 0;
    }

    function ask(reset, action) {
        dialog.querySelector('p').textContent = reset
            ? '초기화하면 작성한 내용과 선택한 사진이 사라집니다.'
            : '페이지를 이동하면 작성한 내용과 사진 변경 사항이 사라질 수 있습니다.';
        proceed.textContent = reset ? '초기화' : '나가기';
        proceed.onclick = () => { dialog.close(); action(); };
        dialog.showModal();
    }

    document.addEventListener('click', event => {
        const link = event.target.closest('a[href]');
        if (!link || link.target === '_blank' || event.defaultPrevented ||
            event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
        if (saving) return event.preventDefault();
        if (!changed()) return;
        event.preventDefault();
        ask(false, () => {
            leaving = true;
            location.assign(link.href);
        });
    });

    let confirmed = false;
    form.addEventListener('reset', event => {
        if (saving) return event.preventDefault();
        if (changed() && !confirmed) {
            event.preventDefault();
            ask(true, () => {
                confirmed = true;
                form.reset();
                confirmed = false;
            });
            return;
        }
        for (const item of selected.keys()) discard(item);
        removed.clear();
        existing.forEach(item => item.hidden = false);
        error.textContent = '';
        refresh();
    });

    window.addEventListener('beforeunload', event => {
        if (!leaving && (changed() || saving)) {
            event.preventDefault();
            event.returnValue = true;
        }
    });

    const submit = form.querySelector('[type="submit"]');
    const caption = submit.textContent;
    function busy(value) {
        saving = value;
        form.inert = value;
        submit.disabled = value;
        submit.textContent = value ? '저장 중…' : caption;
    }
    window.addEventListener('pageshow', event => {
        if (event.persisted) { leaving = false; busy(false); }
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (saving) return;
        const data = new FormData(form);
        for (const id of removed) data.append('removeIds', id);
        for (const file of selected.values()) data.append('images', file);
        error.textContent = '';
        busy(true);
        try {
            const response = await fetch(form.action, {
                method: 'POST', body: data, headers: {'X-Board-Form':'1'}
            });
            if (response.redirected) {
                error.textContent = '로그인이 만료됐어요. 새 탭에서 다시 로그인한 뒤 저장해 주세요.';
                return;
            }
            if (!response.ok) {
                error.textContent = response.status === 413 ? '요청 용량이 너무 큽니다. 사진 크기를 줄여 주세요.'
                    : [400,403,409,500].includes(response.status) ? (await response.text()).slice(0,160)
                    : '저장하지 못했습니다. 입력 내용을 확인해 주세요.';
                return;
            }
            const {url} = await response.json();

leaving = true;

// 추가 기능: 글 수정 완료 시 해당 게시글 상세 화면으로 이동
const edit = location.pathname.match(/^\/board\/edit\/(\d+)\/?$/);

if (edit) {
    const boardId = edit[1];

    location.replace(
        '/board/view/' + boardId + location.search
    );
} else {
    location.assign(url);
}
        } catch {
            leaving = false;
            error.textContent = '저장 결과를 확인하지 못했어요. 새 탭에서 목록을 확인해 주세요.';
        } finally {
            if (!leaving) busy(false);
        }
    });
})();
