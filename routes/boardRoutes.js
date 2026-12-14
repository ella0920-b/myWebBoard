// express module 불러오기
const express = require('express');
const router = express.Router();

// 세션을 활용한 로그인 여부 확인
router.use((req, res, next)=>{
    if(!req.session.userid) {
        return res.redirect('/users/login');
    }

    // 추가 기능: 게시글 검색 조건 및 검색어 유지
    const types = ['title', 'content', 'userid', 'all'];
    const type = types.includes(req.query.type)
        ? req.query.type : 'title';

    const keyword = typeof req.query.keyword === 'string'
        ? req.query.keyword.trim() : '';

    // 추가 기능: 내가 작성한 글 보기
    const mine = req.query.mine === '1';

    // 추가 기능: 게시글 정렬 조건 설정
    const sorts = ['latest', 'oldest', 'high', 'low'];
    const sort = sorts.includes(req.query.sort)
        ? req.query.sort : 'latest';

    const query = new URLSearchParams();

    if(keyword) {
        query.set('type', type);
        query.set('keyword', keyword);
    }

    if(mine) {
        query.set('mine', '1');
    }

    if(sort !== 'latest') {
        query.set('sort', sort);
    }

    res.locals.name = req.session.name;
    res.locals.type = type;
    res.locals.keyword = keyword;
    res.locals.mine = mine;
    res.locals.sort = sort;
    res.locals.searchQuery = query.toString();

    // 추가 기능: 기존 목록 페이지와 검색 및 정렬 조건 유지
    let returnPage = Number(req.query.page) || 0;

    if(!Number.isSafeInteger(returnPage) || returnPage < 0) {
        returnPage = 0;
    }

    res.locals.returnPage = returnPage;

    res.locals.listUrl =
        `/board/list/${returnPage}${query.toString() ? '?' + query.toString() : ''}`;

    next();
});

// 추가 기능 ⑪ 글 작성 및 수정 시 공백 게시글 등록 방지
function validatePost(req, res, next) {
    const {title, content} = req.body || {};

    if(typeof title !== 'string' || !title.trim()) {
        return res.status(400).send('제목을 입력해 주세요.');
    }

    if(typeof content !== 'string' || !content.trim()) {
        return res.status(400).send('내용을 입력해 주세요.');
    }

    next();
}

// 추가 기능 ⑫ 게시글 사진 첨부 및 이미지 검증
const multer = require('multer');
const sharp = require('sharp');
const pool = require('../db/dbConnect');

const maxBytes = 5 * 1024 * 1024;

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        files: 5,
        fileSize: maxBytes + 1,
        fields: 10,
        fieldSize: 100000,
        parts: 17
    }
}).array('images', 5);

function receiveImages(req, res, next) {
    upload(req, res, err => {
        if(!err) return next();

        const msg = err.code === 'LIMIT_FILE_SIZE'
            ? '사진 한 장의 크기는 5MB까지 가능합니다.'
            : '사진은 최대 5장입니다. 첨부 파일과 입력 내용을 확인해 주세요.';

        return res.status(400).send(msg);
    });
}

// 추가 기능: 게시글별 첨부 사진 조회
async function getImages(boardId) {
    const [images] = await pool.query(
        'SELECT idx FROM board_images WHERE board_idx = ? ORDER BY idx',
        [boardId]
    );

    return images;
}

router.get('/image/:idx', async (req, res)=>{
    const idx = Number(req.params.idx);

    if(!Number.isSafeInteger(idx) || idx < 1) {
        return res.sendStatus(400);
    }

    try {
        const [rows] = await pool.execute(
            'SELECT image_type, image_data FROM board_images WHERE idx = ?',
            [idx]
        );

        const image = rows[0];

        if(!image || ![
            'image/jpeg',
            'image/png',
            'image/webp'
        ].includes(image.image_type)) {
            return res.sendStatus(404);
        }

        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');

        return res.type(image.image_type).send(image.image_data);

    } catch(err) {
        console.error('사진 조회 오류', err);

        return res.status(500).send(
            '사진을 불러오지 못했습니다.'
        );
    }
});

// 추가 기능: 사진 형식 확인 및 이미지 용량 최적화
async function prepareImage(file) {
    if(!file.size || file.size > maxBytes) {
        throw new Error('size');
    }

    const picture = sharp(file.buffer, {
        limitInputPixels: 64000000,
        failOn: 'warning'
    });

    const info = await picture.metadata();

    if(!['jpeg', 'png', 'webp'].includes(info.format)) {
        throw new Error('format');
    }

    const data = await picture
        .rotate()
        .resize({
            width: 2400,
            height: 2400,
            fit: 'inside',
            withoutEnlargement: true
        })
        .webp({quality: 85})
        .toBuffer();

    if(data.length > maxBytes) {
        throw new Error('size');
    }

    return data;
}

// 추가 기능: 게시글 및 첨부 사진 등록과 수정
async function savePost(req, res) {
    const {title, content, removeIds} = req.body;
    const userid = req.session.userid;
    const editing = Boolean(req.board);

    const ids = removeIds === undefined
        ? [] : [].concat(removeIds);

    if(
        ids.length > 5 ||
        (!editing && ids.length) ||
        ids.some(id =>
            typeof id !== 'string' ||
            !/^[1-9][0-9]{0,9}$/.test(id)
        )
    ) {
        return res.status(400).send(
            '삭제할 사진을 확인해 주세요.'
        );
    }

    const files = [];

    try {
        for(const file of req.files || []) {
            files.push(await prepareImage(file));
        }
    } catch {
        return res.status(400).send(
            '5MB 이하, 6400만 화소 이하의 정상적인 JPG, PNG, WEBP 사진을 선택해 주세요.'
        );
    }

    let conn;

    try {
        conn = await pool.getConnection();

        await conn.beginTransaction();

        let boardId;

        if(editing) {
            boardId = req.board.idx;

            const [posts] = await conn.query(
                'SELECT userid FROM board WHERE idx = ? FOR UPDATE',
                [boardId]
            );

            if(posts[0]?.userid !== userid) {
                await conn.rollback();

                return res.status(403).send(
                    '수정할 수 없는 게시글입니다.'
                );
            }

            for(const id of ids) {
                const [removed] = await conn.query(
                    `DELETE FROM board_images
                     WHERE board_idx = ? AND idx = ?`,
                    [boardId, id]
                );

                if(!removed.affectedRows) {
                    await conn.rollback();

                    return res.status(409).send(
                        '사진 목록이 변경되었습니다. 새로고침 후 다시 시도해 주세요.'
                    );
                }
            }

            const [images] = await conn.query(
                `SELECT idx FROM board_images
                 WHERE board_idx = ? FOR UPDATE`,
                [boardId]
            );

            if(images.length + files.length > 5) {
                await conn.rollback();

                return res.status(400).send(
                    '기존 사진을 포함해 최대 5장까지 첨부할 수 있습니다.'
                );
            }

            await conn.query(
                `UPDATE board
                 SET title=?, content=?
                 WHERE idx=? AND userid=?`,
                [title, content, boardId, userid]
            );

        } else {
            const [created] = await conn.query(
                `INSERT INTO board
                 (userid, title, content, hit, reg_date, reg_ip)
                 VALUES (?, ?, ?, 0, NOW(), '')`,
                [userid, title, content]
            );

            boardId = created.insertId;
        }

        for(const data of files) {
            const filename =
                require('node:crypto').randomUUID() + '.webp';

            await conn.execute(
                `INSERT INTO board_images
                 (board_idx, image_name, image_type, image_data)
                 VALUES (?, ?, ?, ?)`,
                [boardId, filename, 'image/webp', data]
            );
        }

        await conn.commit();

        // 추가 기능: 글 수정 완료 후 해당 글보기 화면으로 이동
        let url = '/board/list';

        if(editing) {
            const query = new URLSearchParams(
                res.locals.searchQuery
            );

            query.set(
                'page',
                String(res.locals.returnPage)
            );

            url = `/board/view/${boardId}?${query.toString()}`;
        }

        if(req.get('X-Board-Form') === '1') {
            return res.json({url});
        }

        return res.redirect(url);

    } catch(err) {
        if(conn) {
            await conn.rollback().catch(console.error);
        }

        console.error('게시글 저장 오류', err.code);

        return res.status(500).send(
            '저장하지 못했습니다. 사진 용량이나 DB 연결을 확인해 주세요.'
        );

    } finally {
        if(conn) conn.release();
    }
}

// 글쓰기
router.route('/write')
.get((req, res)=>{
    return res.render('write', {
        userid: req.session.userid,
        images: []
    });
})
.post(receiveImages, validatePost, savePost);

// 글 목록
router.route('/list{/*page}')
.get(async (req, res)=>{
    let page = Number(req.params.page) || 0;
    let totalCount = 0;
    let pageCount = 5;
    let totalPage = 0;
    let offset = 0;

    const dbConn = require('../db/dbConnect');

    const {type, keyword, mine, sort} = res.locals;
    const userid = req.session.userid;

    let conditions = [];
    let params = [];

    // 추가 기능: 세션을 활용한 본인 게시글 조회
    if(mine) {
        conditions.push('userid = ?');
        params.push(userid);
    }

    // 추가 기능: 검색 조건에 따른 게시글 조회
    if(keyword) {
        if(type === 'title') {
            conditions.push('INSTR(title, ?) > 0');
            params.push(keyword);

        } else if(type === 'content') {
            conditions.push('INSTR(content, ?) > 0');
            params.push(keyword);

        } else if(type === 'userid') {
            conditions.push('INSTR(userid, ?) > 0');
            params.push(keyword);

        } else if(type === 'all') {
            conditions.push(
                '(INSTR(title, ?) > 0 OR INSTR(content, ?) > 0)'
            );

            params.push(keyword, keyword);
        }
    }

    let where = conditions.length > 0
        ? ' WHERE ' + conditions.join(' AND ')
        : '';

    // 추가 기능: 게시글 정렬
    let orderBy = 'reg_date DESC, idx DESC';

    if(sort === 'oldest') {
        orderBy = 'reg_date ASC, idx ASC';

    } else if(sort === 'high') {
        orderBy = 'hit DESC, idx DESC';

    } else if(sort === 'low') {
        orderBy = 'hit ASC, idx DESC';
    }

    try {
        // 추가 기능: 전체 게시글 및 본인 게시글 개수 조회
        let countSql = `
            SELECT COUNT(*) AS allCount,
                   COUNT(CASE WHEN userid = ? THEN 1 END) AS myCount
            FROM board
        `;

        let [counts] = await dbConn.query(
            countSql,
            [userid]
        );

        let allCount = counts[0].allCount;
        let myCount = counts[0].myCount;

        let sql = 'SELECT COUNT(*) AS cnt FROM board' + where;

        let [results] = await dbConn.query(sql, params);

        totalCount = results[0].cnt;
        totalPage = Math.ceil(totalCount / pageCount);

        if(!Number.isSafeInteger(page) || page < 0) {
            page = 0;
        }

        if(page >= totalPage) {
            page = Math.max(0, totalPage - 1);
        }

        offset = page * pageCount;

        // 추가 기능: 게시글별 댓글 개수 및 사진 첨부 여부 조회
        sql = `
            SELECT idx, userid, title, reg_date, hit,

                (SELECT COUNT(*)
                 FROM comments
                 WHERE comments.board_idx = board.idx)
                 AS commentCount,

                EXISTS(
                    SELECT 1
                    FROM board_images
                    WHERE board_idx = board.idx
                ) AS hasImage

            FROM board
            ${where}
            ORDER BY ${orderBy}
            LIMIT ?, ?
        `;

        let [rows] = await dbConn.query(sql, [
            ...params,
            offset,
            pageCount
        ]);

        return res.render('list', {
            rows: rows,
            page: page,
            totalPage: totalPage,
            totalCount: totalCount,
            allCount: allCount,
            myCount: myCount,
            name: req.session.name
        });

    } catch(err) {
        console.error('게시판 목록 조회 오류:', err);

        return res.status(500).send(
            '게시판 목록 조회 오류'
        );
    }
});

// 글 보기
router.route('/view/:idx')
.get(async (req, res)=>{
    let idx = req.params.idx;
    let page = Number(req.query.page) || 0;

    const dbConn = require('../db/dbConnect');

    function n12br(str) {
        if(typeof str !== 'string') return str;

        return str.replace(/\n/g, '<br>');
    }

    try {
        // 작성자 본인이 아닌 경우 조회수 증가
        let hitSql = `
            UPDATE board
            SET hit = hit + 1
            WHERE idx = ? AND userid != ?
        `;

        await dbConn.query(hitSql, [
            idx,
            req.session.userid
        ]);

        let sql = 'SELECT * FROM board WHERE idx = ?';

        let [rows] = await dbConn.query(sql, [idx]);

        if(rows.length == 0) {
            return res.status(404).send(
                '글이 존재하지 않습니다.'
            );
        }

        rows[0].content = n12br(rows[0].content);

        // 추가 기능: 해당 게시글의 댓글 목록 조회
        let commentSql = `
            SELECT idx, board_idx, userid, content,
                   DATE_FORMAT(
                       reg_date,
                       '%Y-%m-%d %H:%i:%s'
                   ) AS reg_date
            FROM comments
            WHERE board_idx = ?
            ORDER BY idx ASC
        `;

        let [comments] = await dbConn.query(
            commentSql,
            [idx]
        );

        return res.render('view', {
            row: rows[0],
            page: page,
            userid: req.session.userid,
            name: req.session.name,
            comments: comments,
            images: await getImages(idx)
        });

    } catch(err) {
        console.error('글 조회 오류:', err);

        return res.status(500).send('글 조회 오류');
    }
});

// 게시글 작성자 확인
async function checkWriter(req, res, next) {
    const dbConn = require('../db/dbConnect');
    let idx = req.params.idx;

    try {
        let sql = 'SELECT * FROM board WHERE idx = ?';

        let [rows] = await dbConn.query(sql, [idx]);

        if(rows.length == 0) {
            return res.status(404).send(
                '글이 존재하지 않습니다.'
            );
        }

        if(rows[0].userid !== req.session.userid) {
            return res.status(403).send(
                '작성자만 수정 및 삭제가 가능합니다.'
            );
        }

        req.board = rows[0];

        next();

    } catch(err) {
        console.error('작성자 확인 오류:', err);

        return res.status(500).send(
            '작성자 확인 오류'
        );
    }
}

// 글 수정
router.route('/edit/:idx')
.get(checkWriter, async (req, res)=>{
    return res.render('edit', {
        row: req.board,
        images: await getImages(req.board.idx)
    });
})
.post(checkWriter, receiveImages, validatePost, savePost);

// 글 삭제
router.route('/del/:idx')
.get(checkWriter, (req, res)=>{
    return res.render('del');
})
.post(checkWriter, async (req, res)=>{
    let idx = req.params.idx;
    let userid = req.session.userid;

    const dbConn = require('../db/dbConnect');

    try {
        let sql = `
            DELETE FROM board
            WHERE idx=? AND userid=?
        `;

        let [results] = await dbConn.query(sql, [
            idx,
            userid
        ]);

        if(results.affectedRows === 0) {
            return res.render('del_res', {
                error: true
            });
        }

        return res.redirect('/board/list');

    } catch(err) {
        console.error('삭제 쿼리 실행 오류:', err);

        return res.render('del_res', {
            error: true
        });
    }
});

// 추가 기능 ⑧ 댓글 등록
router.post('/comment/:idx', async (req, res)=>{
    const boardIdx = Number(req.params.idx);
    const userid = req.session.userid;

    const content = typeof req.body.content === 'string'
        ? req.body.content.trim() : '';

    if(!Number.isSafeInteger(boardIdx) || boardIdx <= 0) {
        return res.status(400).json({
            message: '잘못된 게시글 번호입니다.'
        });
    }

    if(!content) {
        return res.status(400).json({
            message: '댓글 내용을 입력해주세요.'
        });
    }

    if(content.length > 500) {
        return res.status(400).json({
            message: '댓글은 500자까지 작성할 수 있습니다.'
        });
    }

    const dbConn = require('../db/dbConnect');

    const pooled = typeof dbConn.getConnection === 'function';

    let conn;
    let transaction = false;

    try {
        conn = pooled
            ? await dbConn.getConnection()
            : dbConn;

        if(pooled) {
            await conn.beginTransaction();
            transaction = true;
        }

        let sql = `
            INSERT INTO comments
            (board_idx, userid, content, reg_date)
            VALUES (?, ?, ?, NOW())
        `;

        let [results] = await conn.query(sql, [
            boardIdx,
            userid,
            content
        ]);

        // 추가 기능 ⑩ 다른 회원이 작성한 댓글만 알림으로 저장
        await conn.query(`
            INSERT INTO notifications
            (receiver_id, sender_id, board_idx, comment_idx)

            SELECT b.userid, c.userid, b.idx, c.idx

            FROM comments c
            JOIN board b ON b.idx = c.board_idx
            JOIN \`user\` u ON u.userid = b.userid

            WHERE c.idx = ?
            AND b.userid <> c.userid
        `, [results.insertId]);

        let [rows] = await conn.query(`
            SELECT idx, board_idx, userid, content,
                   DATE_FORMAT(
                       reg_date,
                       '%Y-%m-%d %H:%i:%s'
                   ) AS reg_date
            FROM comments
            WHERE idx = ?
        `, [results.insertId]);

        if(transaction) {
            await conn.commit();
            transaction = false;
        }

        return res.status(201).json({
            comment: rows[0]
        });

    } catch(err) {
        if(transaction) {
            await conn.rollback().catch(console.error);
        }

        console.error('댓글 등록 오류:', err);

        return res.status(500).json({
            message: '댓글 등록 중 오류가 발생했습니다.'
        });

    } finally {
        if(pooled && conn) conn.release();
    }
});

// 추가 기능: 댓글 작성자 본인만 댓글 삭제
router.post('/comment/delete/:idx', async (req, res)=>{
    const idx = Number(req.params.idx);
    const userid = req.session.userid;

    if(!Number.isSafeInteger(idx) || idx <= 0) {
        return res.status(400).json({
            message: '잘못된 댓글 번호입니다.'
        });
    }

    const dbConn = require('../db/dbConnect');

    try {
        let sql = `
            DELETE FROM comments
            WHERE idx = ? AND userid = ?
        `;

        let [results] = await dbConn.query(sql, [
            idx,
            userid
        ]);

        if(results.affectedRows === 0) {
            return res.status(403).json({
                message: '본인이 작성한 댓글만 삭제할 수 있습니다.'
            });
        }

        return res.json({
            success: true
        });

    } catch(err) {
        console.error('댓글 삭제 오류:', err);

        return res.status(500).json({
            message: '댓글 삭제 중 오류가 발생했습니다.'
        });
    }
});

// 추가 기능 ⑩ 최근 댓글 알림 5개 조회 및 읽지 않은 알림 개수 표시
router.get('/notifications', async (req, res)=>{
    const db = require('../db/dbConnect');
    const userid = req.session.userid;

    res.set('Cache-Control', 'no-store');

    try {
        const [items] = await db.query(`
            SELECT n.idx,
                   n.sender_id,
                   n.board_idx,
                   n.comment_idx,
                   n.is_read,

                   DATE_FORMAT(
                       n.reg_date,
                       '%Y-%m-%d %H:%i'
                   ) AS created,

                   b.title,
                   LEFT(c.content, 80) AS preview

            FROM notifications n

            JOIN board b
                ON b.idx = n.board_idx

            JOIN comments c
                ON c.idx = n.comment_idx
                AND c.board_idx = n.board_idx

            WHERE n.receiver_id = ?

            ORDER BY n.idx DESC
            LIMIT 5
        `, [userid]);

        const [counts] = await db.query(`
            SELECT COUNT(*) AS unread
            FROM notifications
            WHERE receiver_id = ?
            AND is_read = 0
        `, [userid]);

        return res.json({
            items,
            unread: Number(counts[0].unread)
        });

    } catch(err) {
        console.error('알림 조회 오류', err);

        return res.status(500).json({
            message: '알림을 불러오지 못했습니다.'
        });
    }
});

// 추가 기능: 알림 모두 읽음 처리
router.post('/notifications/read-all', async (req, res)=>{
    const db = require('../db/dbConnect');

    try {
        await db.query(`
            UPDATE notifications
            SET is_read = 1
            WHERE receiver_id = ?
            AND is_read = 0
        `, [req.session.userid]);

        return res.json({
            success: true
        });

    } catch(err) {
        console.error('알림 일괄 처리 오류', err);

        return res.status(500).json({
            message: '모두 읽음 처리에 실패했습니다.'
        });
    }
});

// 추가 기능: 개별 알림 읽음 처리 및 해당 댓글 위치로 이동
router.post('/notifications/:idx/read', async (req, res)=>{
    const db = require('../db/dbConnect');

    const idx = Number(req.params.idx);

    if(!Number.isSafeInteger(idx) || idx <= 0) {
        return res.status(400).json({
            message: '잘못된 알림 번호입니다.'
        });
    }

    const args = [
        idx,
        req.session.userid
    ];

    try {
        await db.query(`
            UPDATE notifications
            SET is_read = 1
            WHERE idx = ?
            AND receiver_id = ?
        `, args);

        const [rows] = await db.query(`
            SELECT board_idx, comment_idx
            FROM notifications
            WHERE idx = ?
            AND receiver_id = ?
        `, args);

        if(!rows.length) {
            return res.status(404).json({
                message: '더 이상 볼 수 없는 알림입니다.'
            });
        }

        return res.json(rows[0]);

    } catch(err) {
        console.error('알림 처리 오류', err);

        return res.status(500).json({
            message: '알림을 처리하지 못했습니다.'
        });
    }
});

module.exports = router;