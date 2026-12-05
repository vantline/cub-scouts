import { describe, expect, it } from 'vitest';
import { backLinkFor } from './backLink';

describe('backLinkFor', () => {
  it('画面の階層で親へ戻る', () => {
    expect(backLinkFor('/')).toBeNull();
    expect(backLinkFor('/sync')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/reports')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/curriculum')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/curriculum/scouts/abc')).toEqual({ to: '/curriculum', label: 'ブックの記録' });
    expect(backLinkFor('/curriculum/check')).toEqual({ to: '/curriculum', label: 'ブックの記録' });
    expect(backLinkFor('/activities/new')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/activities/a1/attendance')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/activities/a1/edit')).toEqual({ to: '/activities/a1/attendance', label: '出欠' });
    expect(backLinkFor('/password')).toEqual({ to: '/sync', label: '同期' });
    expect(backLinkFor('/admin/scouts')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/admin/scouts/new')).toEqual({ to: '/admin/scouts', label: 'スカウト一覧' });
    expect(backLinkFor('/admin/scouts/s1')).toEqual({ to: '/admin/scouts', label: 'スカウト一覧' });
    expect(backLinkFor('/admin/dens')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/admin/settings')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/about')).toEqual({ to: '/', label: 'ホーム' });
  });

  it('末尾のスラッシュがあっても同じ', () => {
    expect(backLinkFor('/curriculum/')).toEqual({ to: '/', label: 'ホーム' });
    expect(backLinkFor('/curriculum/scouts/abc/')).toEqual({ to: '/curriculum', label: 'ブックの記録' });
  });
});
