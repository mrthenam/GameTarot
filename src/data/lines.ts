// Everything the witch says out loud, grouped by moment. Each line has a recorded voice
// (public/voice, made by `npm run voice`): after editing a line, run it again to re-record.
// Keep them short and spoken: a line that runs past a breath gets in the way of playing.

export const LINES = {
  welcome: ['Chào lữ khách... Hãy chọn một lá bài nhé.'],
  idle: ['Lá nào đang gọi bạn?', 'Cứ nghe theo trực giác.', 'Ta vẫn đang chờ đây...'],
  pick: ['Lá này chọn bạn rồi.', 'Chọn hay lắm...', 'Ồ, trực giác tốt đấy.'],
  seals: ['Nào, phá ba phong ấn đi!'],
  upgrade: ['', 'Ồ? Năng lượng đổi rồi!', 'Không thể nào...!', 'CÁC VÌ SAO RUNG CHUYỂN!'],
  reveal: [
    ['Vũ trụ có lời nhắn cho bạn.', 'Nghe này...'],
    ['Ồ, một dấu hiệu may mắn!', 'Định mệnh mỉm cười rồi.'],
    ['Thật là phi thường!'],
    ['Huyền thoại! Ta chưa từng thấy!'],
  ],
  shuffle: ['Để ta xáo lại bài nào...', 'Bộ bài đang thì thầm...'],
  noTurns: ['Hết lượt rồi... mai quay lại nhé.'],
  pity: ['Năng lượng đầy rồi... lá này không tầm thường đâu!'],
  offline: ['Mây che mất rồi... thử lại sau nhé.'],
  poke: ['Hihi... chọc ta làm gì, chọn bài đi!', 'Ta không phải lá bài đâu nhé~', 'Suỵt... các vì sao đang nghe lén đấy.'],
};
