import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip);

type ActivityDay = { date: string; items: number };
type DashboardChartData = { dailyActivity: ActivityDay[] | null };

const barOptions = (
  days: ActivityDay[],
  onSelectDate?: (date: string) => void,
): ChartOptions<'bar'> => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
  onClick: (_event, elements) => {
    const index = elements[0]?.index;
    if (typeof index === 'number' && days[index]) onSelectDate?.(days[index].date);
  },
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isActivityDay(value: unknown): value is ActivityDay {
  return (
    isRecord(value) &&
    typeof value.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    typeof value.items === 'number' &&
    Number.isInteger(value.items) &&
    value.items >= 0
  );
}

function readChartData(value: unknown): DashboardChartData {
  if (!isRecord(value) || !Array.isArray(value.dailyActivity)) {
    return { dailyActivity: null };
  }
  return {
    dailyActivity: value.dailyActivity.every(isActivityDay) ? value.dailyActivity : null,
  };
}

function dateLabel(value: string): string {
  const [year = 0, month = 1, day = 1] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function DashboardCharts({
  data,
  selectedDate,
  onSelectDate,
  primaryColor = '#2458c6',
}: {
  data: unknown;
  selectedDate?: string;
  onSelectDate?: (date: string) => void;
  primaryColor?: string;
}) {
  const { dailyActivity } = readChartData(data);
  const days = dailyActivity ?? [];
  const activityData: ChartData<'bar', number[], string> = {
    labels: days.map((day) => dateLabel(day.date)),
    datasets: [
      {
        label: 'News items',
        data: days.map((day) => day.items),
        backgroundColor: primaryColor,
      },
    ],
  };

  return (
    <section className="dashboard-chart-grid" aria-label="Dashboard activity">
      <article className="dashboard-chart-card">
        <h2>News activity</h2>
        {dailyActivity && days.length ? (
          <>
            <div className="dashboard-chart-canvas" role="img" aria-label="News items by day chart">
              <Bar data={activityData} options={barOptions(days, onSelectDate)} />
            </div>
            <p className="chart-summary">Your sources · last 7 days · select a bar to view items</p>
            <div className="dashboard-day-selectors" aria-label="Select activity date">
              {days.map((day) => (
                <button
                  type="button"
                  className="dashboard-day-selector"
                  aria-pressed={selectedDate === day.date}
                  key={day.date}
                  onClick={() => onSelectDate?.(day.date)}
                >
                  <span>{dateLabel(day.date)}</span>
                  <strong>{day.items}</strong>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="empty-state">No news activity in the last 7 days.</p>
        )}
      </article>
    </section>
  );
}
