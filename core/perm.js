/* QLHH core/perm — quyền theo vai trò + lọc dữ liệu nhạy cảm (chạy ở MÁY CHỦ trước khi trả về). */
var QPerm=(function(){
  var READ=['auth.me','sync.pull','sync.ver','feedback.add','voucher.get','voucher.list','sx.get','serial.get','report.loi','report.theKho'];   // thẻ kho: chỉ số lượng
  var EDIT=['item.upsert','item.stop','group.upsert','supplier.upsert','price.add','customer.upsert','project.upsert','unit.upsert','voucher.create','lsx.create','lsx.xuatSX','lsx.nhapTP','kcs.add','pxx.issue','install.add','bh.create','bh.update','bh.replace'];
  var ADMIN=['user.upsert','feedback.update','admin.schemaCheck','warehouse.upsert','voucher.reverse','period.lock','stock.rebuild','template.upsert','lsx.chiPhi','lsx.chiPhiHuy','lsx.huy','pxx.cancel','install.void','bh.replaceVoid','period.lockYear','period.reopenYear'];
  var REPORT=['report.nxt','report.wip','report.bh','report.soChiTiet','report.giaVon','report.khoaSo','report.nhatKy'];   // báo cáo có tiền: Quản trị + Kế toán (chỉ đọc)
  var ACT={XEM:READ,NHAP_LIEU:READ.concat(EDIT),KE_TOAN:READ.concat(REPORT),QUAN_TRI:READ.concat(EDIT,ADMIN,REPORT)};
  /* Ai được thấy giá nhập / giá vốn / giá thành / giá trị kho / tổng tiền: Quản trị + Kế toán (đợt 4A). */
  function seesPrice(role){return role==='QUAN_TRI'||role==='KE_TOAN';}
  var TABS=['items','groups','suppliers','prices','warehouses','units','customers','projects','vouchers','stock','serials','templates','lsx','cabinets','pxx','lapDat','pbh'];
  function can(role,action){return !!ACT[role]&&ACT[role].indexOf(action)>=0;}
  function copy(a){return (a||[]).map(function(o){var c={};for(var k in o)if(k!=='_row')c[k]=o[k];return c;});}
  function filterForRole(role,email,d){
    var out={users:[],feedback:[],logs:[],config:{}};TABS.forEach(function(k){out[k]=[];});
    if(!ACT[role])return out;
    var admin=role==='QUAN_TRI',c=d.config||{};
    TABS.forEach(function(k){out[k]=copy(d[k]);});
    out.config={ngayKhoaSo:c.ngayKhoaSo||'',ngayKhoaMax:c.ngayKhoaMax||'',khoaNam:c.khoaNam||'',maCongTy:c.maCongTy||''};
    if(!seesPrice(role)){
      out.items.forEach(function(i){delete i.giaVon;});
      out.prices=out.prices.filter(function(p){return p.loai!=='NHAP';});
      out.vouchers.forEach(function(p){delete p.tongTien;});
      out.stock.forEach(function(t){delete t.giaTri;});
    }
    if(!admin)out.feedback=copy(d.feedback).filter(function(f){return f.email===email;});
    else{out.users=copy(d.users);out.feedback=copy(d.feedback);out.logs=copy(d.logs);}
    return out;
  }
  /* Dòng phiếu: người không phải Quản trị / Kế toán không thấy đơn giá / thành tiền / giá trị kho (kể cả phiếu nhập do chính họ lập). */
  function filterLines(role,lines){
    var c=copy(lines);if(seesPrice(role))return c;
    c.forEach(function(l){delete l.donGia;delete l.thanhTien;delete l.giaTriKho;delete l.chenhLechGV;});return c;
  }
  return {can:can,filterForRole:filterForRole,filterLines:filterLines,seesPrice:seesPrice,ACT:ACT};
})();
if(typeof module!=='undefined')module.exports=QPerm;
