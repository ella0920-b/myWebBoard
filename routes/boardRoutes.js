// express module 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
// 라우팅 설정
router.route('/write')
.get((req,res)=>{
    res.render('write');
})
.post(async(req,res)=>{
// post data 얻기
    const {userid, title, content} = req.body;
    if( !userid || !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    } 
    // mysql 모듈 불러오기
    const dbConn = require('../db/dbConnect');
    // 글 등록
    try{
        let sql = `insert into board values(NULL, '${userid}', '${title}','${content}',0,now(),'')`;
        let [results] = await dbConn.query(sql);
        console.log('글 등록 성공:', results);
        return res.render('write_res', {error:false});
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
});
// 글 목록
router.route('/list/{*page}') // 선택적 파라메터로 page 받기
.get(async (req, res)=>{
    let page = req.params.page || 0; // 페이지 받기
    // 변수 설정
    let totalCount = 0; // 전체 글의 수
    let pageCount = 5;  // 페이지 당 글의 수 
    let totalPage = 0;  // 전체 페이지 수
    let offset = 0;     // 페이지의 시작 글 위치
    // db 연결
    let dbConn = require('../db/dbConnect');
    try{
        // 전체 글의 수 조회
        let sql = 'select count(*) as cnt from board';
        let [results] = await dbConn.query(sql);
        totalCount = results[0].cnt;
        totalPage = Math.ceil(totalCount/pageCount);
        if( page < 0 ) page = 0;
        if( page >= totalPage ) page = totalPage-1;
        offset = page * pageCount;
    } catch(err) {
        console.error('전체 글수 조회 오류:', err);
        return res.status(400).send('전체 글수 조회 오류');
    }
    // 페이지 글 목록 조회
    try{
        let sql = `select idx, userid, title, reg_date, hit from board order by idx desc limit ${offset}, ${pageCount} `;
        let [rows] = await dbConn.query(sql);
        return res.render('list', {rows: rows, page: page, totalPage: totalPage});
    }
    catch(err) {
        console.error(`${page} 페이지 글 목록 조회 오류:`, err);
        return res.status(400).send('게시판 목록 조회 오류');
    }
}); 

module.exports = router;