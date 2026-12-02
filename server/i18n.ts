/** Server messages in the UI language, chosen by the client's `x-xdraw-lang` header. */
export type Lang = 'vi' | 'en';

const MSG = {
  noPrompt: { vi: 'Chưa nhập yêu cầu.', en: 'The request is empty.' },
  noDiagram: { vi: 'Chưa có sơ đồ để review.', en: 'There is no diagram to review.' },
  noImages: { vi: 'Chưa có ảnh sơ đồ để review.', en: 'There are no diagram images to review.' },
  badImage: { vi: 'Ảnh gửi lên phải là PNG.', en: 'Images must be PNG.' },
  tooLarge: { vi: 'Yêu cầu quá lớn.', en: 'The request is too large.' },
  notJson: { vi: 'Body không phải JSON.', en: 'The body is not JSON.' },
  needJson: { vi: 'Cần content-type application/json.', en: 'Expected content-type application/json.' },
  refused: { vi: 'Yêu cầu bị từ chối.', en: 'Request refused.' },
  agentOffline: { vi: 'Máy chạy AI đang offline.', en: 'The AI machine is offline.' },
  agentLost: { vi: 'Máy chạy AI vừa mất kết nối.', en: 'The AI machine just disconnected.' },
  agentBusy: { vi: 'Máy chạy AI đang bận với các yêu cầu khác. Thử lại sau ít phút.', en: 'The AI machine is busy with other requests. Try again in a few minutes.' },
  folderChanged: { vi: 'Thư mục làm việc vừa được đổi ở cửa sổ khác. Tải lại trang để làm tiếp.', en: 'The drawing folder was changed in another window. Reload the page to go on.' },
  noBuild: {
    vi: 'Chưa có bản build. Chạy `npm run dev` để phát triển, hoặc `npm run build` trước khi `npm start`.',
    en: 'No build yet. Run `npm run dev` for development, or `npm run build` before `npm start`.',
  },
  noIcon: { vi: 'Chưa mô tả icon cần vẽ.', en: 'Describe the icon to draw.' },
  noTranslate: { vi: 'Không có lời đọc nào để dịch, hoặc thiếu ngôn ngữ đích.', en: 'Nothing to translate, or no target language.' },
  badTranslate: { vi: 'AI trả về số câu dịch không khớp. Thử lại.', en: 'The AI returned a different number of lines. Try again.' },
} as const;

export type MsgKey = keyof typeof MSG;

export const langOf = (header: string | string[] | undefined): Lang => (String(header ?? '').toLowerCase().startsWith('en') ? 'en' : 'vi');
export const msg = (lang: Lang, key: MsgKey) => MSG[key][lang];
