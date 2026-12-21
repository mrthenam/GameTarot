// The 22 Major Arcana: Vietnamese names, keywords and the witch's reading of each.
// The witch reads `message` aloud: after editing one, run `npm run voice` to re-record it.
// A reading is three short sentences (about 30 words, under 10 s spoken): the card, what it means
// for the player, one warm nudge.

export type Element = 'fire' | 'water' | 'air' | 'earth';

/** The element each card belongs to (the usual tarot correspondences): the first thing its seals give away. */
export const ELEMENTS: Record<Element, { name: string; color: string }> = {
  fire: { name: 'Lửa', color: '#ff7038' },
  water: { name: 'Nước', color: '#4aa0ff' },
  air: { name: 'Gió', color: '#74e6d8' },
  earth: { name: 'Đất', color: '#8ee06a' },
};

export interface TarotCard {
  id: number;
  element: Element;
  numeral: string;
  nameVi: string;
  nameEn: string;
  keywords: [string, string, string];
  message: string;
}

export const TAROT: TarotCard[] = [
  { id: 0, element: 'air', numeral: '0', nameVi: 'Chàng Khờ', nameEn: 'The Fool', keywords: ['Khởi đầu', 'Tự do', 'Phiêu lưu'],
    message: 'Chàng Khờ mời bạn bước vào một hành trình mới. Đừng chờ mọi thứ hoàn hảo, cứ hồn nhiên mà thử. Vũ trụ luôn che chở những trái tim dám bắt đầu.' },
  { id: 1, element: 'air', numeral: 'I', nameVi: 'Nhà Ảo Thuật', nameEn: 'The Magician', keywords: ['Ý chí', 'Sáng tạo', 'Hành động'],
    message: 'Nhà Ảo Thuật nói rằng mọi thứ bạn cần đã nằm trong tay. Chỉ còn thiếu bước đầu tiên thôi. Hãy nói rõ điều mình muốn rồi bắt tay vào làm, phép màu sẽ thành hình.' },
  { id: 2, element: 'water', numeral: 'II', nameVi: 'Nữ Tư Tế', nameEn: 'The High Priestess', keywords: ['Trực giác', 'Bí ẩn', 'Tĩnh lặng'],
    message: 'Nữ Tư Tế khẽ nhắc rằng câu trả lời đã ở sẵn trong lòng bạn. Hôm nay hãy sống chậm một chút và lắng nghe linh cảm. Trực giác của bạn đang sáng như trăng rằm.' },
  { id: 3, element: 'earth', numeral: 'III', nameVi: 'Nữ Hoàng', nameEn: 'The Empress', keywords: ['Sung túc', 'Yêu thương', 'Nảy nở'],
    message: 'Nữ Hoàng mang đến một mùa sung túc. Những gì bạn gieo đang bắt đầu nở hoa. Hãy chiều chuộng bản thân một chút, vì khi bạn yêu mình, điều tốt đẹp sẽ tự tìm đến.' },
  { id: 4, element: 'fire', numeral: 'IV', nameVi: 'Hoàng Đế', nameEn: 'The Emperor', keywords: ['Vững vàng', 'Kỷ luật', 'Che chở'],
    message: 'Hoàng Đế bảo rằng bạn đủ sức làm chủ mọi chuyện. Hãy biến mong muốn thành một kế hoạch rõ ràng và giữ kỷ luật. Sự vững vàng của bạn sẽ là chỗ dựa cho người khác.' },
  { id: 5, element: 'earth', numeral: 'V', nameVi: 'Giáo Hoàng', nameEn: 'The Hierophant', keywords: ['Niềm tin', 'Học hỏi', 'Truyền thống'],
    message: 'Giáo Hoàng gửi đến bạn một lời khuyên quý từ người đi trước. Hãy mở lòng lắng nghe và học hỏi. Những giá trị tốt đẹp bạn gìn giữ sẽ soi đường cho bạn.' },
  { id: 6, element: 'air', numeral: 'VI', nameVi: 'Tình Nhân', nameEn: 'The Lovers', keywords: ['Tình yêu', 'Hòa hợp', 'Lựa chọn'],
    message: 'Tình Nhân báo hiệu một kết nối đẹp đang đến gần. Khi đứng trước lựa chọn, hãy chọn điều cho bạn được là chính mình. Yêu thương chân thành luôn mang lại hạnh phúc.' },
  { id: 7, element: 'water', numeral: 'VII', nameVi: 'Cỗ Xe', nameEn: 'The Chariot', keywords: ['Chiến thắng', 'Quyết tâm', 'Tiến lên'],
    message: 'Cỗ Xe đang lao về phía trước, và bạn là người cầm cương. Hãy giữ mắt vào đích đến, đừng để lời bàn tán làm chậm bước. Chiến thắng đang chờ bạn.' },
  { id: 8, element: 'fire', numeral: 'VIII', nameVi: 'Sức Mạnh', nameEn: 'Strength', keywords: ['Can đảm', 'Kiên nhẫn', 'Dịu dàng'],
    message: 'Sức mạnh thật sự nằm ở một trái tim bình tĩnh. Gặp chuyện khó, hãy hít thật sâu và mềm mỏng đối diện. Bạn bản lĩnh hơn mình nghĩ nhiều đấy.' },
  { id: 9, element: 'earth', numeral: 'IX', nameVi: 'Ẩn Sĩ', nameEn: 'The Hermit', keywords: ['Suy ngẫm', 'Thông thái', 'Nội tâm'],
    message: 'Ẩn Sĩ nâng ngọn đèn nhỏ, nhắc bạn chậm lại một chút. Hãy dành cho mình một buổi tối yên tĩnh. Ngọn đèn trong tim sẽ chỉ cho bạn điều thật sự quan trọng.' },
  { id: 10, element: 'fire', numeral: 'X', nameVi: 'Vòng Quay Định Mệnh', nameEn: 'Wheel of Fortune', keywords: ['May mắn', 'Bước ngoặt', 'Vận mệnh'],
    message: 'Vòng Quay Định Mệnh đang xoay về phía bạn! Một cơ hội bất ngờ sắp xuất hiện. Hãy để ý những dấu hiệu nhỏ, và sẵn sàng nắm lấy khi thời cơ đến.' },
  { id: 11, element: 'air', numeral: 'XI', nameVi: 'Công Lý', nameEn: 'Justice', keywords: ['Công bằng', 'Sự thật', 'Cân bằng'],
    message: 'Công Lý cho biết nỗ lực của bạn đã được ghi nhận, và phần thưởng xứng đáng đang đến. Nếu còn phân vân, hãy cân nhắc bằng cả lý trí lẫn trái tim.' },
  { id: 12, element: 'water', numeral: 'XII', nameVi: 'Người Treo Ngược', nameEn: 'The Hanged Man', keywords: ['Buông bỏ', 'Góc nhìn mới', 'Chờ đợi'],
    message: 'Người Treo Ngược mời bạn nhìn mọi việc từ một góc khác. Điều tưởng là bế tắc, có khi chỉ cần buông bớt. Khoảng lặng hôm nay đang chuẩn bị cho một ngày mai rực rỡ.' },
  { id: 13, element: 'water', numeral: 'XIII', nameVi: 'Sự Chuyển Hóa', nameEn: 'Death', keywords: ['Khép lại', 'Tái sinh', 'Đổi mới'],
    message: 'Sự Chuyển Hóa không phải kết thúc, mà là một cánh cửa mới. Hãy nhẹ nhàng buông những điều không còn hợp với bạn. Như cánh bướm rời kén, bạn đang đổi thay.' },
  { id: 14, element: 'fire', numeral: 'XIV', nameVi: 'Tiết Độ', nameEn: 'Temperance', keywords: ['Hài hòa', 'Chữa lành', 'Kiên nhẫn'],
    message: 'Tiết Độ nhắc bạn tìm sự cân bằng, giữa làm và nghỉ, giữa cho và nhận. Cứ từ từ thôi. Mọi thứ đang dần hòa hợp và tốt đẹp hơn.' },
  { id: 15, element: 'earth', numeral: 'XV', nameVi: 'Ác Quỷ', nameEn: 'The Devil', keywords: ['Cám dỗ', 'Giải phóng', 'Đam mê'],
    message: 'Đừng sợ lá Ác Quỷ. Sợi xích trói bạn thật ra rất lỏng, chìa khóa vẫn ở trong tay bạn. Hãy gọi tên điều đang níu chân mình, rồi mạnh dạn buông nó ra.' },
  { id: 16, element: 'fire', numeral: 'XVI', nameVi: 'Tòa Tháp', nameEn: 'The Tower', keywords: ['Đột phá', 'Thức tỉnh', 'Làm mới'],
    message: 'Tòa Tháp rung chuyển là một lời thức tỉnh. Thay đổi bất ngờ chỉ phá đi những gì vốn đã không vững. Cứ bình tĩnh, bạn sẽ xây nên điều tốt hơn trước.' },
  { id: 17, element: 'air', numeral: 'XVII', nameVi: 'Ngôi Sao', nameEn: 'The Star', keywords: ['Hy vọng', 'Cảm hứng', 'Chữa lành'],
    message: 'Ngôi Sao lấp lánh sau cơn giông, mang theo hy vọng. Những vết thương cũ đang lành lại. Tối nay hãy ngước nhìn trời và ước một điều, các vì sao đang lắng nghe.' },
  { id: 18, element: 'water', numeral: 'XVIII', nameVi: 'Mặt Trăng', nameEn: 'The Moon', keywords: ['Giấc mơ', 'Trực giác', 'Bí ẩn'],
    message: 'Mặt Trăng soi xuống một con đường đầy sương. Đừng vội tin lời đồn hay nỗi lo trong đầu. Hãy để trực giác dẫn lối, bình minh đang đến rất gần.' },
  { id: 19, element: 'fire', numeral: 'XIX', nameVi: 'Mặt Trời', nameEn: 'The Sun', keywords: ['Niềm vui', 'Thành công', 'Rạng rỡ'],
    message: 'Mặt Trời đang chiếu thẳng vào bạn! Niềm vui và thành công sẽ ngập tràn những ngày tới. Hãy cười thật tươi và tự tin tỏa sáng, bạn xứng đáng với điều đó.' },
  { id: 20, element: 'fire', numeral: 'XX', nameVi: 'Phán Xét', nameEn: 'Judgement', keywords: ['Thức tỉnh', 'Vươn mình', 'Tiếng gọi'],
    message: 'Tiếng kèn Phán Xét đánh thức một ước mơ bạn từng gác lại. Hãy tha thứ cho quá khứ và đáp lại tiếng gọi ấy. Đã đến lúc bạn vươn mình.' },
  { id: 21, element: 'earth', numeral: 'XXI', nameVi: 'Thế Giới', nameEn: 'The World', keywords: ['Hoàn thành', 'Viên mãn', 'Thành tựu'],
    message: 'Thế Giới là lá bài của sự viên mãn. Một chặng đường đã khép lại trọn vẹn. Hãy ăn mừng thành quả của mình, vì một chân trời mới đang mở ra.' },
];

/** Cards that feel "lucky": preferred when a high-rarity gift is drawn. */
export const LUCKY_CARDS = [10, 17, 19, 21, 3, 7];
