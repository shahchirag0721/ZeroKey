import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import axios from 'axios';
import { buildActivityMonth } from '@/lib/organizationDashboardInsights';
import { listOrganizationActivity, type OrganizationActivityEvent } from '@/lib/organizationApi';

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const weekdays = Array.from({ length: 7 }, (_, index) => weekdayFormat.format(new Date(2026, 0, 4 + index)));
const monthLimit = 200;

type MonthLoad = {
  timestamp: number;
  state: 'ready' | 'error' | 'restricted';
  events: OrganizationActivityEvent[];
  oldest: number | null;
};

export function OrganizationActivityCalendar({ organizationId }: { organizationId: string }) {
  const now = new Date();
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const [monthTimestamp, setMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState(now.getDate());
  const [load, setLoad] = useState<MonthLoad>();
  const [attempt, setAttempt] = useState(0);
  const month = new Date(monthTimestamp);
  const isFutureMonth = monthTimestamp > currentMonth;
  const result = load?.timestamp === monthTimestamp ? load : undefined;

  useEffect(() => {
    if (isFutureMonth) return;
    const controller = new AbortController();
    const start = new Date(monthTimestamp);
    const next = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    void listOrganizationActivity(organizationId, {
      from: start.toISOString(),
      before: next.toISOString(),
      limit: monthLimit,
      signal: controller.signal,
    }).then(({ events, nextBefore }) => {
      if (controller.signal.aborted) return;
      const cutoff = Date.parse(nextBefore);
      setLoad({ timestamp: monthTimestamp, state: 'ready', events, oldest: Number.isFinite(cutoff) ? cutoff : null });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const restricted = axios.isAxiosError(error) && error.response?.status === 403;
      setLoad({ timestamp: monthTimestamp, state: restricted ? 'restricted' : 'error', events: [], oldest: null });
    });
    return () => controller.abort();
  }, [organizationId, monthTimestamp, isFutureMonth, attempt]);

  const days = buildActivityMonth(result?.events ?? [], month, now);
  const selectedDay = days[selectedDate - 1];
  const peak = Math.max(1, ...days.map(day => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const loading = !isFutureMonth && !result;

  function moveMonth(offset: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1).getTime();
    setLoad(undefined);
    setMonth(next);
    setSelectedDate(next === currentMonth ? now.getDate() : 1);
  }

  function dayStatus(day: (typeof days)[number]) {
    if (day.date > now) return 'Future date';
    if (loading) return 'Loading';
    if (result?.state !== 'ready') return 'Activity unavailable';
    if (result.oldest !== null && day.date.getTime() <= result.oldest) {
      return day.count > 0 ? `${day.count} events shown · partial day` : 'Outside retrieved activity';
    }
    return `${day.count} ${day.count === 1 ? 'event' : 'events'}`;
  }

  return (
    <div className="zk-od-calendar">
      <div className="zk-od-calendar-toolbar">
        <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}><ChevronLeft size={17} /></button>
        <h3 aria-live="polite">{monthFormat.format(month)}</h3>
        <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}><ChevronRight size={17} /></button>
      </div>
      <div className="zk-od-calendar-grid" role="group" aria-label={monthFormat.format(month)} aria-busy={loading}>
        {weekdays.map((weekday, index) => <span key={index} className="zk-od-calendar-weekday" aria-hidden="true">{weekday}</span>)}
        {days.map((day, index) => {
          const future = day.date > now;
          const text = `${dateFormat.format(day.date)} · ${dayStatus(day)}`;
          return (
            <button
              type="button"
              key={day.key}
              data-level={Math.ceil(day.count / peak * 4)}
              data-future={future || undefined}
              aria-pressed={selectedDate === index + 1}
              aria-current={day.date.toDateString() === now.toDateString() ? 'date' : undefined}
              aria-label={text}
              title={text}
              style={index === 0 ? { gridColumnStart: day.date.getDay() + 1 } : undefined}
              onClick={() => setSelectedDate(index + 1)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
      <p className="zk-od-calendar-readout" aria-live="polite">
        <span>{dateFormat.format(selectedDay.date)}</span>
        <strong>{dayStatus(selectedDay)}</strong>
      </p>
      <div className="zk-od-calendar-status" role="status">
        {isFutureMonth ? 'Upcoming month' : loading ? 'Loading month activity…' : result?.state === 'restricted'
          ? 'Your role cannot view organization activity.' : result?.state === 'error'
            ? <>Couldn’t load month activity. <button type="button" onClick={() => { setLoad(undefined); setAttempt(value => value + 1); }}>Try again</button></>
            : result?.oldest !== null
              ? `${total} events shown · latest ${monthLimit} available for this month`
              : `${total} ${total === 1 ? 'event' : 'events'} this month · local dates`}
      </div>
    </div>
  );
}
