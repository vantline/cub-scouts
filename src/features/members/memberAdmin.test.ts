import { describe, expect, it } from 'vitest';
import { generateTempPassword, wouldLeaveNoAdmin, type AdminMember } from './memberAdminRules';

const m = (id: string, role: AdminMember['role'], active = true): AdminMember => ({
  member_id: id, user_id: `u${id}`, display_name: id, role, active, email: null, last_sign_in_at: null, banned: false,
});

describe('wouldLeaveNoAdmin', () => {
  const members = [m('a', 'admin'), m('b', 'leader'), m('c', 'admin', false)];
  it('最後の有効な管理者を降格・停止すると true', () => {
    expect(wouldLeaveNoAdmin(members, 'a', { role: 'leader', active: true })).toBe(true);
    expect(wouldLeaveNoAdmin(members, 'a', { role: 'admin', active: false })).toBe(true);
  });
  it('ほかに有効な管理者が残る・管理者以外の変更なら false', () => {
    expect(wouldLeaveNoAdmin(members, 'b', { role: 'leader', active: false })).toBe(false);
    expect(wouldLeaveNoAdmin([...members, m('d', 'admin')], 'a', { role: 'leader', active: true })).toBe(false);
    expect(wouldLeaveNoAdmin(members, 'b', { role: 'admin', active: true })).toBe(false);
  });
});

describe('generateTempPassword', () => {
  it('12文字で、読み間違えやすい文字を含まない', () => {
    for (let i = 0; i < 50; i++) {
      const p = generateTempPassword();
      expect(p).toHaveLength(12);
      expect(p).not.toMatch(/[0O1lI]/);
    }
  });
});
