import { Link } from 'react-router-dom';
import { Notice } from '../../app/ui';

/** 在籍中なのに生年月日が未入力の人がいるときの注意（学年が分からないので名簿に出せない） */
export function MissingBirthDateNotice({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Notice tone="warn">
      生年月日が未入力のスカウトが {count} 人います（学年が分からないため表示していません）。
      <Link to="/admin/scouts?view=no-birth-date" className="ml-1 underline">
        スカウトの一覧で確認する
      </Link>
    </Notice>
  );
}
