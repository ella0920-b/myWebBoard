// express module 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
// 라우팅 설정
router.route('/reg')
.get((req,res)=>{
    res.render('register');
})
.post(async(req,res)=>{
       // 추가 기능: 서버에서 비밀번호 일치 여부 확인
    const {userid, passwd, passwdCheck, name, email} = req.body;

    if(!userid || !passwd || !passwdCheck || !name || !email) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }

    if(passwd !== passwdCheck) {
        return res.render('register_res', {
            error: true,
            msg: '비밀번호가 일치하지 않습니다.'
        });
    }
    // mysql 모듈 불러오기
    const dbConn = require('../db/dbConnect');
    // 아이디 중복 여부 확인
    try{
        let sql = `select * from user where userid='${userid}'`;
        let [rows] = await dbConn.query(sql);
        if( rows.length > 0 ) {
            console.error('중복 아이디');
            return res.render('register_res', {error: true, msg: '이미 사용중인 아이디 입니다.'});
        }
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
    // 사용자 추가
    try{
        let sql = `insert into user values('${userid}', password('${passwd}'),'${name}','${email}',now())`;
        let [results] = await dbConn.query(sql);
        console.log('사용자 등록 성공:', results);
        return res.render('register_res', {error:false, name: name});
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
});

// 라우팅 설정
router.route('/login')
.get((req,res)=>{
    res.render('login');
})
.post(async(req,res)=>{
// post data 얻기
    const {userid, passwd} = req.body;
    if( !userid || !passwd ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    } 
    // mysql 모듈 불러오기
    const dbConn = require('../db/dbConnect');
    // 사용자 확인
    try{
        let sql = `select * from user where userid='${userid}' and passwd=password('${passwd}')`;
        let [rows] = await dbConn.query(sql);
        if( rows.length == 0 ) {
            console.error('로그인 오류');
            return res.render('login_res', {error: true, msg: '아이디 또는 비밀번호가 일치하지 않습니다.'});
        }
        console.log('사용자 로그인:', userid);
        let name = rows[0].name;
        // 세션에 인증 정보 저장
        req.session.userid = userid;
        req.session.name = name;

    // 추가 기능: 로그인 성공 후 아이디 저장 여부 확인
    return res.render('login_res', {
        error: false,
        name: name,
        userid: userid
    });
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
});

router.route('/info')
.get((req,res)=>{
    // 세션에서 인증 정보 얻기
    let userid = req.session.userid;
    let name = req.session.name;
    if( !userid || !name ) {
        return res.status(401).send('로그인이 필요합니다.');
    }
    return res.status(200).send(`사용자 정보: ${userid} / ${name}`);
});

// 추가 기능: 세션 삭제를 통한 로그아웃
router.post('/logout', (req, res)=>{
    req.session.destroy((err)=>{
        if(err) {
            console.error('로그아웃 오류:', err);
            return res.status(500).send('로그아웃 오류');
        }

        res.clearCookie('connect.sid');
        return res.redirect('/users/login');
    });
});

module.exports = router;