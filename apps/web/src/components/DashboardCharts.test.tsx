import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardCharts } from './DashboardCharts';

vi.mock('react-chartjs-2', () => {
  const MockChart = ({
    data,
    options,
  }: {
    data: { labels: string[]; datasets: { data: number[] }[] };
    options?: { onClick?: (event: unknown, elements: { index: number }[]) => void };
  }) => (
    <>
      <div
        data-testid="rendered-chart"
        data-labels={data.labels.join('|')}
        data-values={data.datasets.map((dataset) => dataset.data.join(':')).join('|')}
      />
      <button
        type="button"
        data-testid="select-chart-bar"
        onClick={() => options?.onClick?.({}, [{ index: 1 }])}
      >
        Select second bar
      </button>
    </>
  );
  return { Bar: MockChart };
});

const chartData = {
  dailyActivity: [
    { date: '2026-11-06', items: 1, deliveries: 0 },
    { date: '2026-11-07', items: 0, deliveries: 2 },
  ],
};

describe('DashboardCharts', () => {
  it('renders the owner activity chart and selects the day when a bar is clicked', () => {
    const onSelectDate = vi.fn();
    render(
      <DashboardCharts
        data={chartData}
        selectedDate="2026-11-06"
        onSelectDate={onSelectDate}
        primaryColor="#123456"
      />,
    );

    expect(screen.getByTestId('rendered-chart')).toHaveAttribute('data-values', '1:0');
    expect(screen.getByTestId('rendered-chart').closest('article')).not.toHaveClass(
      'dashboard-chart-card',
    );
    expect(screen.getByRole('button', { name: /7 Nov0/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('select-chart-bar'));
    expect(onSelectDate).toHaveBeenCalledWith('2026-11-07');
  });

  it('shows an empty state when there is no activity', () => {
    render(<DashboardCharts data={{ dailyActivity: [] }} />);

    expect(screen.getByText('No news activity in the last 7 days.')).toBeInTheDocument();
    expect(screen.queryByTestId('rendered-chart')).not.toBeInTheDocument();
  });
});
