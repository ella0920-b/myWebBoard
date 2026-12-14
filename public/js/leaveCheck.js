// 추가 기능: 게시글 작성 및 수정 중 페이지 이탈 방지

const boardForm = document.getElementById('boardForm');
const titleInput = boardForm.elements.namedItem('title');
const contentInput = boardForm.elements.namedItem('content');

const originalTitle = titleInput.defaultValue;
const originalContent = contentInput.defaultValue;

let allowLeave = false;
let allowReset = false;
let nextAction = null;

function isChanged() {
    return titleInput.value !== originalTitle ||
           contentInput.value !== originalContent;
}

const popup = document.createElement('dialog');

popup.className = 'leave-popup';
popup.setAttribute('aria-labelledby', 'leaveTitle');

popup.innerHTML = `
    <small>SU:ON COMMUNITY</small>

    <h2 id="leaveTitle">작성 중인 내용이 있습니다.</h2>

    <p id="leaveMessage">
        페이지를 이동하면 작성한 내용이 사라질 수 있습니다.
    </p>

    <div class="leave-buttons">
        <button type="button" class="btn pale"
                id="stayBtn" autofocus>
            계속 작성하기
        </button>

        <button type="button" class="btn"
                id="leaveBtn">
            나가기
        </button>
    </div>
`;

document.body.appendChild(popup);

const stayBtn = document.getElementById('stayBtn');
const leaveBtn = document.getElementById('leaveBtn');
const leaveMessage = document.getElementById('leaveMessage');

function showLeavePopup(action, reset = false) {
    nextAction = action;

    if(reset) {
        leaveMessage.textContent =
            '초기화하면 작성한 내용이 모두 사라집니다.';
        leaveBtn.textContent = '초기화';
    } else {
        leaveMessage.textContent =
            '페이지를 이동하면 작성한 내용이 사라질 수 있습니다.';
        leaveBtn.textContent = '나가기';
    }

    popup.showModal();
}

stayBtn.addEventListener('click', function() {
    popup.close();
    nextAction = null;
});

popup.addEventListener('cancel', function() {
    nextAction = null;
});

leaveBtn.addEventListener('click', function() {
    const action = nextAction;

    nextAction = null;
    popup.close();

    if(action) {
        action();
    }
});

document.querySelectorAll('a[href]').forEach(function(link) {
    link.addEventListener('click', function(event) {

        if(event.ctrlKey || event.metaKey ||
           event.shiftKey || event.altKey ||
           event.button !== 0 ||
           link.target === '_blank') {
            return;
        }

        if(!isChanged()) {
            return;
        }

        event.preventDefault();

        showLeavePopup(function() {
            allowLeave = true;
            window.location.href = link.href;
        });
    });
});

boardForm.addEventListener('reset', function(event) {
    if(allowReset || !isChanged()) {
        clearError(titleInput, titleError);
        clearError(contentInput, contentError);
        return;
    }

    event.preventDefault();

    showLeavePopup(function() {
        allowReset = true;
        boardForm.reset();
        allowReset = false;
    }, true);
});

window.addEventListener('beforeunload', function(event) {
    if(!allowLeave && isChanged()) {
        event.preventDefault();
        event.returnValue = true;
    }
});

window.addEventListener('pageshow', function() {
    allowLeave = false;
});

// 추가 기능: 게시글 작성 및 수정 시 공백 입력 방지

const titleError = document.createElement('div');
titleError.className = 'input-error-message';
titleError.id = 'titleError';
titleError.setAttribute('aria-live', 'polite');

const contentError = document.createElement('div');
contentError.className = 'input-error-message';
contentError.id = 'contentError';
contentError.setAttribute('aria-live', 'polite');

titleInput.insertAdjacentElement('afterend', titleError);
contentInput.insertAdjacentElement('afterend', contentError);

titleInput.setAttribute('aria-describedby', 'titleError');
contentInput.setAttribute('aria-describedby', 'contentError');

function showError(input, errorBox, message) {
    errorBox.textContent = message;
    input.classList.add('input-error');
    input.setAttribute('aria-invalid', 'true');
}

function clearError(input, errorBox) {
    errorBox.textContent = '';
    input.classList.remove('input-error');
    input.removeAttribute('aria-invalid');
}

function validateTitle() {
    if(!titleInput.value.trim()) {
        showError(
            titleInput,
            titleError,
            '제목은 공백만 입력할 수 없습니다.'
        );
        return false;
    }

    clearError(titleInput, titleError);
    return true;
}

function validateContent() {
    if(!contentInput.value.trim()) {
        showError(
            contentInput,
            contentError,
            '내용은 공백 또는 줄바꿈만 입력할 수 없습니다.'
        );
        return false;
    }

    clearError(contentInput, contentError);
    return true;
}

titleInput.addEventListener('input', function() {
    if(titleInput.value.trim()) {
        clearError(titleInput, titleError);
    }
});

contentInput.addEventListener('input', function() {
    if(contentInput.value.trim()) {
        clearError(contentInput, contentError);
    }
});

boardForm.noValidate = true;

boardForm.addEventListener('submit', function(event) {
    const titleValid = validateTitle();
    const contentValid = validateContent();

    if(!titleValid || !contentValid) {
        event.preventDefault();
        allowLeave = false;

        if(!titleValid) {
            titleInput.focus();
        } else {
            contentInput.focus();
        }

        return;
    }

    allowLeave = true;
});