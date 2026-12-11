/* QLHH core/acc — sổ sách kế toán kho (đợt 4A, §20): tài khoản kho theo nhóm hàng, bút toán gợi ý theo TT 133/2016/TT-BTC,
   thẻ kho (S09-DNN), sổ chi tiết vật tư hàng hoá (S07-DNN), N-X-T theo kho / theo tài khoản, giá vốn theo khách hàng / công trình.
   Thuần JS, dùng chung máy chủ và trình duyệt. Mọi số liệu lấy từ CÙNG bộ máy sổ kho (QStock.replay, opts.trace) → khớp N-X-T. */
var QAcc=(function(){
  var K=typeof QStock!=='undefined'?QStock:require('./stock.js');
  var TKS=['152','153','155','156'];
  var TK_TEN={'152':'Nguyên liệu, vật liệu','153':'Công cụ, dụng cụ','154':'Chi phí SXKD dở dang','155':'Thành phẩm','156':'Hàng hoá'};
  /* Bút toán gợi ý theo loại phiếu. 'KHO' = TK kho của mã hàng (152/153/155/156). null = không hạch toán giá trị (chỉ số lượng). */
  var HT={
    TON_DAU:{no:'KHO',co:'',ghiChu:'Số dư đầu kỳ (nhập số dư, không định khoản)'},
    NHAP_MUA:{no:'KHO',co:'331',ghiChu:'Thuế GTGT được khấu trừ (nếu có hoá đơn): Nợ 1331 / Có 331; trả ngay: Có 111/112'},
    NHAP_KHAC:{no:'KHO',co:'711',ghiChu:'Thừa chưa rõ nguyên nhân: Có 3381 thay cho 711'},
    KHACH_TRA:{no:'KHO',co:'632',ghiChu:'Giảm doanh thu hàng bán bị trả lại hạch toán riêng (Nợ 511, 3331 / Có 131)'},
    NHAP_TP:{no:'KHO',co:'154'},
    NHAP_LAI_SX:{no:'KHO',co:'154'},
    XUAT_SX:{no:'154',co:'KHO'},
    XUAT_BAN:{no:'632',co:'KHO'},
    XUAT_CONG_TRINH:{no:'632',co:'KHO',ghiChu:'Công trình còn dở dang: Nợ 154 thay cho 632'},
    XUAT_BH:{no:'6421',co:'KHO',ghiChu:'Đã trích dự phòng bảo hành: Nợ 352 thay cho 6421'},
    XUAT_SUA:{no:'632',co:'KHO',ghiChu:'Doanh thu phí sửa: Nợ 131/111 / Có 511, 3331'},
    XUAT_HUY:{no:'632',co:'KHO',ghiChu:'Hao hụt sau khi trừ bồi thường: 632; chưa rõ nguyên nhân: Nợ 1381; tổn thất ngoài định mức: Nợ 811'},
    CHUYEN_LOI:{no:'632',co:'KHO'},
    TRA_NCC:{no:'331',co:'KHO',ghiChu:'Chênh lệch giá gốc ↔ giá vốn BQ: TK 632'},
    NHAN_NCC:{no:'KHO',co:'711',ghiChu:'Hoặc ghi giảm chi phí bảo hành: Có 6421 (352); có trả phí sửa cho NCC: Có 331'},
    CHUYEN_SUA:{no:'KHO',co:'711',ghiChu:'Hoặc ghi giảm chi phí bảo hành: Có 6421 (352) thay cho 711'},
    KIEM_KE:{thua:{no:'KHO',co:'3381'},thieu:{no:'1381',co:'KHO'}},
    NHAP_HANG_LOI:null,GUI_NCC:null,TRA_KHACH_SUA:null,CHUYEN_KHO:null
  };
  /* Khách trả hàng của phiếu XUẤT BẢO HÀNH: không phải hàng bán bị trả lại → ghi giảm chi phí bảo hành (duyệt vòng 1 A1). */
  var KT_BH={no:'KHO',co:'6421',ghiChu:'Hàng xuất bảo hành được trả lại: ghi giảm chi phí bảo hành (Có 352 nếu đã trích dự phòng)'};
  function htOf(loai,gocLoai){return loai==='KHACH_TRA'&&gocLoai==='XUAT_BH'?KT_BH:HT[loai];}
  var MAU={nhap:'Mẫu số 01 - VT',xuat:'Mẫu số 02 - VT',kk:'Mẫu số 05 - VT'},TT133='(Ban hành theo Thông tư số 133/2016/TT-BTC ngày 26/8/2016 của Bộ Tài chính)';

  /* TK kho của mã hàng: TK của nhóm (kế thừa nhóm cha), không khai báo → 155 nếu là thành phẩm của mẫu tủ, còn lại 156. */
  function tkMap(items,groups,templates){
    var g={},tp={},it={};(groups||[]).forEach(function(x){g[x.maNhom]=x;});(templates||[]).forEach(function(t){tp[t.maHang]=1;});(items||[]).forEach(function(i){it[i.maHang]=i;});
    var memo={};
    return function(ma){if(memo[ma])return memo[ma];var i=it[ma],n=i&&i.nhom,k=0,r='';
      while(n&&g[n]&&k++<50){var t=String(g[n].tk||'');if(TKS.indexOf(t)>=0){r=t;break;}n=g[n].cha;}
      return memo[ma]=r||(tp[ma]?'155':'156');};
  }
  function validTk(t){return t===''||t===undefined||t===null||TKS.indexOf(String(t))>=0;}

  /* Sổ ghi từng dòng: chạy lại toàn bộ phiếu hoàn tất có ghi biến động; kèm chỉ mục phiếu. */
  function ledger(vouchers,opts){
    var act=(vouchers||[]).filter(function(p){return p&&p.trangThai==='HOAN_TAT';}),by={};act.forEach(function(p){by[p.soPhieu]=p;});
    var o={};for(var k in (opts||{}))o[k]=opts[k];o.trace=true;
    var r=K.replay(act,o),loi={};((opts&&opts.khoLoi)||[]).forEach(function(x){loi[x]=1;});
    return {trace:r.trace,lines:r.lines,adj:r.adj,by:by,loi:loi,ton:r.ton};
  }
  function goc(L,p){return p.loai==='DAO'?L.by[p.phieuGoc]||{}:p;}
  function q3(x){return Math.round(x*1000)/1000;}
  /* Cột của một biến động: nhập nếu (tăng và không phải phiếu đảo) hoặc (giảm và là phiếu đảo — ghi âm vào cột của phiếu gốc). */
  function isNhap(d,dao){return (d>0)!==!!dao;}
  function desc(L,p,names){var g=goc(L,p),t=K.TYPES[g.loai]||{},n=names||{};
    var who=g.maNCC?(n.ncc&&n.ncc[g.maNCC])||g.maNCC:g.maKH?(n.kh&&n.kh[g.maKH])||g.maKH:'';
    var s=p.loai==='DAO'?'Đảo '+p.phieuGoc+' ('+(t.ten||g.loai)+')'+(p.lyDo?' — '+p.lyDo:''):(t.ten||p.loai)+(p.lyDo?' — '+p.lyDo:'');
    if(who)s+=' · '+who;if(g.loai==='CHUYEN_KHO'||g.loai==='CHUYEN_SUA'||g.loai==='CHUYEN_LOI')s+=' · '+g.kho+' → '+g.khoDen;if(g.soLSX)s+=' · lệnh '+g.soLSX;
    return s;}

  /* Thẻ kho S09-DNN: 1 mã × 1 kho, chỉ số lượng. */
  function theKho(L,ma,kho,from,to,names){
    var dau=0,rows=[],tn=0,tx=0;
    L.trace.forEach(function(t){if(t.maHang!==ma||!t.k[kho])return;var d=t.k[kho];
      if(t.ngay<from){dau+=d;return;}if(t.ngay>to)return;
      var p=L.by[t.soPhieu]||{},dao=p.loai==='DAO',n=isNhap(d,dao);
      rows.push({ngay:t.ngay,ngayNX:p.ngay,soNhap:n?p.soPhieu:'',soXuat:n?'':p.soPhieu,loai:goc(L,p).loai,dao:dao||undefined,dienGiai:desc(L,p,names),nhap:n?d:0,xuat:n?0:-d});});
    var ton=dau;rows.forEach(function(r){ton=q3(ton+r.nhap-r.xuat);r.ton=ton;tn+=r.nhap;tx+=r.xuat;});
    return {dauKy:q3(dau),rows:rows,tongNhap:q3(tn),tongXuat:q3(tx),cuoiKy:q3(ton)};
  }
  /* TK đối ứng của một dòng sổ chi tiết. */
  function tkDu(loai,nhapCol,gocLoai){var h=htOf(loai,gocLoai);if(!h)return '';if(loai==='KIEM_KE')return nhapCol?'3381':'1381';var x=nhapCol?h.co:h.no;return x==='KHO'?'':x;}
  /* Sổ chi tiết S07-DNN: 1 mã toàn công ty (không gồm kho hàng lỗi), số lượng + thành tiền. */
  function soChiTiet(L,ma,from,to,names){
    var dq=0,dv=0,rows=[],c={nhapQ:0,nhapV:0,xuatQ:0,xuatV:0};
    L.trace.forEach(function(t){if(t.maHang!==ma||(!t.dq&&!t.dv))return;
      if(t.ngay<from){dq+=t.dq;dv+=t.dv;return;}if(t.ngay>to)return;
      var p=L.by[t.soPhieu]||{},dao=p.loai==='DAO',g=goc(L,p),n=isNhap(t.dq||t.dv,dao),adj=L.adj[t.soPhieu+'#'+t.dong]||0;
      rows.push({soPhieu:p.soPhieu,ngay:t.ngay,ngayCT:p.ngay,loai:g.loai,dao:dao||undefined,dienGiai:desc(L,p,names),tkDu:tkDu(g.loai,n,(L.by[g.phieuGoc]||{}).loai),
        donGia:t.dq?Math.round(Math.abs(t.dv/t.dq)):'',nhapQ:n?t.dq:0,nhapV:n?t.dv:0,xuatQ:n?0:-t.dq,xuatV:n?0:-t.dv,chenhLech:adj||undefined});});
    var q=dq,v=dv,dau={q:q3(dq),v:dv};
    rows.forEach(function(r){q=q3(q+r.nhapQ-r.xuatQ);v=v+r.nhapV-r.xuatV;r.tonQ=q;r.tonV=v;c.nhapQ+=r.nhapQ;c.nhapV+=r.nhapV;c.xuatQ+=r.xuatQ;c.xuatV+=r.xuatV;});
    c.nhapQ=q3(c.nhapQ);c.xuatQ=q3(c.xuatQ);
    return {dau:dau,rows:rows,cong:c,cuoi:{q:q3(q),v:v}};
  }
  /* N-X-T theo kho: SL theo kho; nhập / xuất theo giá trị dòng phiếu tại kho (chuyển kho mang giá trị dòng). Tồn đầu / cuối từng kho = SL kho × giá vốn BQ toàn công ty
     tại thời điểm đó (phần lẻ làm tròn dồn vào kho có SL lớn nhất) → không bao giờ âm, tồn 0 thì giá trị 0; chênh lệch do BQ chung ghi cột dcKho (Σ các kho = 0).
     Kho hàng lỗi: chỉ SL. (duyệt vòng 1 B2) */
  function nxtKho(L,from,to){
    var R={},P={};function R0(k,m){var x=k+'|'+m;return R[x]||(R[x]={kho:k,maHang:m,dauQ:0,dauV:0,nhapQ:0,nhapV:0,xuatQ:0,xuatV:0,cuoiQ:0,cuoiV:0,dcKho:0,theoLoai:{}});}
    function P0(m){return P[m]||(P[m]={dq:0,dv:0,cq:0,cv:0});}
    L.trace.forEach(function(t){if(t.ngay>to)return;var p=L.by[t.soPhieu]||{},dao=p.loai==='DAO',g=goc(L,p),ks=Object.keys(t.k),val={},pm=P0(t.maHang);
      pm.cq+=t.dq;pm.cv+=t.dv;if(t.ngay<from){pm.dq+=t.dq;pm.dv+=t.dv;}
      if(g.loai==='CHUYEN_KHO'){var lv=L.lines[t.soPhieu+'#'+t.dong]||0;ks.forEach(function(k){val[k]=L.loi[k]?0:(t.k[k]>0?lv:-lv);});}
      else if(t.dv){var nk=ks.filter(function(k){return !L.loi[k];});var tgt=nk.length?nk[0]:(g.loai==='CHUYEN_SUA'?g.khoDen:g.kho);val[tgt]=(val[tgt]||0)+t.dv;if(ks.indexOf(tgt)<0)ks.push(tgt);}
      ks.forEach(function(k){var d=t.k[k]||0,v=val[k]||0,r=R0(k,t.maHang);if(!d&&!v)return;
        if(t.ngay<from){r.dauQ+=d;return;}
        var n=isNhap(d||v,dao),key=g.loai==='KIEM_KE'?(n?'KIEM_KE_THUA':'KIEM_KE_THIEU'):g.loai,tl=r.theoLoai[key]||(r.theoLoai[key]={q:0,v:0});
        if(n){r.nhapQ+=d;r.nhapV+=v;tl.q+=d;tl.v+=v;}else{r.xuatQ-=d;r.xuatV-=v;tl.q-=d;tl.v-=v;}});});
    var rows=Object.keys(R).map(function(x){var r=R[x];r.cuoiQ=q3(r.dauQ+r.nhapQ-r.xuatQ);['dauQ','nhapQ','xuatQ'].forEach(function(f){r[f]=q3(r[f]);});
      Object.keys(r.theoLoai).forEach(function(k){r.theoLoai[k].q=q3(r.theoLoai[k].q);});return r;});
    function alloc(m,qf,vf,pv,pq){var ks=rows.filter(function(r){return r.maHang===m&&!L.loi[r.kho]&&r[qf]>0;});ks.forEach(function(r){r[vf]=0;});
      if(!(pq>0)||!ks.length||pv<=0)return;var big=ks.reduce(function(a,r){return r[qf]>a[qf]?r:a;},ks[0]),acc=0;
      ks.forEach(function(r){if(r===big)return;r[vf]=Math.round(pv*r[qf]/pq);acc+=r[vf];});big[vf]=pv-acc;}
    Object.keys(P).forEach(function(m){var p=P[m];alloc(m,'dauQ','dauV',p.dv,q3(p.dq));alloc(m,'cuoiQ','cuoiV',p.cv,q3(p.cq));});
    rows.forEach(function(r){r.dcKho=r.cuoiV-(r.dauV+r.nhapV-r.xuatV);});
    return rows.sort(function(a,b){return a.kho<b.kho?-1:a.kho>b.kho?1:a.maHang<b.maHang?-1:a.maHang>b.maHang?1:0;})
      .filter(function(r){return r.dauQ||r.dauV||r.nhapQ||r.nhapV||r.xuatQ||r.xuatV||r.cuoiQ||r.cuoiV;});
  }
  /* N-X-T theo tài khoản: cộng các dòng N-X-T theo mã (QStock.nxt) theo TK kho; dòng 154 từ báo cáo dở dang (QSX.wipReport). */
  function nxtTk(rows,tkOf,wip){
    var T={};function T0(k){return T[k]||(T[k]={tk:k,ten:TK_TEN[k]||'',soMa:0,dauV:0,nhapV:0,xuatV:0,cuoiV:0,dcV:0,theoLoai:{}});}
    TKS.forEach(T0);
    (rows||[]).forEach(function(r){var t=T0(tkOf(r.maHang));t.soMa++;['dauV','nhapV','xuatV','cuoiV','dcV'].forEach(function(f){t[f]+=r[f]||0;});
      Object.keys(r.theoLoai||{}).forEach(function(k){var x=t.theoLoai[k]||(t.theoLoai[k]={v:0});x.v+=r.theoLoai[k].v;});});
    var w=T0('154');(wip||[]).forEach(function(r){var cp=0;Object.keys(r.cp||{}).forEach(function(k){cp+=r.cp[k];});var xl=r.xuatLK!==undefined?r.xuatLK:r.linhKien,nl=r.nhapLai||0;
      w.soMa++;w.dauV+=r.dauKy;w.nhapV+=xl+cp;w.xuatV+=r.nhapTP+nl-(r.kcHuy||0);w.cuoiV+=r.cuoiKy;});   // Nợ 154: linh kiện xuất + chi phí; Có 154: nhập TP + nhập lại linh kiện + kết chuyển huỷ (duyệt vòng 1 B4)
    return ['152','153','154','155','156'].concat(Object.keys(T).filter(function(k){return ['152','153','154','155','156'].indexOf(k)<0;}).sort()).map(function(k){return T[k];});
  }
  /* Giá vốn theo khách hàng / công trình: Xuất bán + Xuất công trình − Khách trả (khách/công trình theo phiếu gốc), đảo ghi âm theo ngày hiệu lực; Xuất sửa thu tiền tách cột. */
  function giaVon(L,from,to,effOf){
    var R={},tong={xuatBan:0,xuatCT:0,khachTra:0,thuan:0,xuatSua:0,chuyenLoi:0,xuatHuy:0,tong632:0};
    var F={XUAT_BAN:'xuatBan',XUAT_CONG_TRINH:'xuatCT',KHACH_TRA:'khachTra',XUAT_SUA:'xuatSua'},F2={CHUYEN_LOI:'chuyenLoi',XUAT_HUY:'xuatHuy'};
    Object.keys(L.by).forEach(function(so){var p=L.by[so],d=effOf(p);if(!d||d<from||d>to)return;
      var dao=p.loai==='DAO',g=goc(L,p),f=F[g.loai],f2=F2[g.loai];if((!f&&!f2)||L.loi[g.kho])return;
      var v=0;(g.lines||[]).forEach(function(l){v+=L.lines[p.soPhieu+'#'+l.dong]||0;});if(dao)v=-v;
      if(f2){tong[f2]+=v;return;}   // giá vốn khác (đối chiếu TK 632), không theo khách
      if(g.loai==='KHACH_TRA'&&(L.by[g.phieuGoc]||{}).loai==='XUAT_BH')return;   // trả hàng xuất bảo hành: ghi giảm chi phí BH (6421), không phải giá vốn
      var cust=g.loai==='KHACH_TRA'?L.by[g.phieuGoc]||g:g,key=(cust.maKH||'')+'|'+(cust.maCongTrinh||'');
      var r=R[key]||(R[key]={maKH:cust.maKH||'',maCongTrinh:cust.maCongTrinh||'',xuatBan:0,xuatCT:0,khachTra:0,thuan:0,xuatSua:0,phieu:[]});
      r[f]+=v;r.phieu.push({soPhieu:p.soPhieu,ngay:d,loai:g.loai,dao:dao||undefined,phieuGoc:dao?p.phieuGoc:undefined,giaTri:v});});
    var rows=Object.keys(R).sort().map(function(k){var r=R[k];r.thuan=r.xuatBan+r.xuatCT-r.khachTra;r.phieu.sort(function(a,b){return a.ngay<b.ngay?-1:a.ngay>b.ngay?1:0;});
      ['xuatBan','xuatCT','khachTra','thuan','xuatSua'].forEach(function(f){tong[f]+=r[f];});return r;});
    tong.tong632=tong.thuan+tong.xuatSua+tong.chuyenLoi+tong.xuatHuy;   // đối chiếu số phát sinh Nợ 632 từ kho
    return {rows:rows,tong:tong};
  }
  /* Bút toán gợi ý cho 1 phiếu in: [{no, co, soTien}] gộp theo cặp TK. lines: dòng phiếu (đủ giá trị); loai: loại phiếu GỐC; sign: -1 cho phiếu đảo. */
  function entries(loai,lines,tkOf,sign,priced,gocLoai){
    var h=htOf(loai,gocLoai);if(!h)return [];sign=sign||1;var m={},out=[];
    function add(no,co,v){if(!v)return;var k=no+'|'+co;if(!m[k]){m[k]={no:no,co:co,soTien:0};out.push(m[k]);}m[k].soTien+=sign*v;}
    /* Chênh lệch giá vốn (adj = giá gốc − giá trị rời kho): hàng RA kho (Có KHO): adj > 0 → Có 632; adj < 0 → Nợ 632 / Có KHO, bút toán chính giảm tương ứng.
       Hàng VÀO kho bị đảo (Nợ KHO): phần lệch ghi Nợ 632 / Có TK đối ứng. Mọi số tiền dương; phiếu đảo nhân −1 cả bút toán. */
    (lines||[]).forEach(function(l){var tk=tkOf(l.maHang),r=function(x){return x==='KHO'?tk:x;},v=Number(priced&&l.thanhTien!==''&&l.thanhTien!==undefined?l.thanhTien:l.giaTriKho)||0,adj=Number(l.chenhLechGV)||0;
      var x=loai==='KIEM_KE'?(Number(l.slThucTe)-Number(l.slSoSach)>0?h.thua:h.thieu):h;
      if(x.co==='KHO'){if(adj>=0){add(r(x.no),tk,v);add(r(x.no),'632',adj);}else{add(r(x.no),tk,v+adj);add('632',tk,-adj);}}
      else{add(r(x.no),r(x.co),v);add('632',r(x.co),adj);}});
    return out.filter(function(e){return e.soTien;});
  }
  return {TKS:TKS,TK_TEN:TK_TEN,HT:HT,htOf:htOf,MAU:MAU,TT133:TT133,tkMap:tkMap,validTk:validTk,ledger:ledger,theKho:theKho,soChiTiet:soChiTiet,nxtKho:nxtKho,nxtTk:nxtTk,giaVon:giaVon,entries:entries,desc:desc};
})();
if(typeof module!=='undefined')module.exports=QAcc;
