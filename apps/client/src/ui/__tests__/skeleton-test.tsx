import { render } from '@testing-library/react-native';

import { MuchakuchaThemeProvider } from '../primitives';
import { DetailSkeleton, ListSkeleton, NoteSkeleton, TodaySkeleton } from '../skeleton';

const renderOwned = (node: React.ReactElement) =>
  render(<MuchakuchaThemeProvider>{node}</MuchakuchaThemeProvider>);

describe('skeleton loading placeholders', () => {
  test('ListSkeleton exposes progress semantics with the caller label', async () => {
    const view = await renderOwned(
      <ListSkeleton label="正在加载任务" flush leading="circle" trailing groupLabel />,
    );
    const progress = view.getByLabelText('正在加载任务');
    expect(progress.props.accessibilityRole).toBe('progressbar');
    expect(progress.props.accessibilityState).toEqual({ busy: true });
  });

  test('DetailSkeleton exposes progress semantics with the caller label', async () => {
    const view = await renderOwned(<DetailSkeleton label="正在加载日程" fields={4} />);
    expect(view.getByLabelText('正在加载日程').props.accessibilityRole).toBe('progressbar');
  });

  test('NoteSkeleton exposes progress semantics with the caller label', async () => {
    const view = await renderOwned(<NoteSkeleton label="正在加载笔记" />);
    expect(view.getByLabelText('正在加载笔记').props.accessibilityRole).toBe('progressbar');
  });

  test('TodaySkeleton exposes progress semantics with the caller label', async () => {
    const view = await renderOwned(<TodaySkeleton label="正在加载今日安排" />);
    expect(view.getByLabelText('正在加载今日安排').props.accessibilityRole).toBe('progressbar');
  });
});
