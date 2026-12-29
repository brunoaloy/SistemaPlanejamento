import { br } from '../calendarDates';
import { upsNumber } from './calendarSummary';
import type { UpsDay } from './models';

/** UPS por equipe e dia dos serviços filtrados no Cadastro. */
export default function UpsSummary({ days }: { days?: UpsDay[] | null }) {
  if (!days) return <p className="ups-hint">Filtre por data para ver os UPS de cada equipe por dia.</p>;
  if (!days.length) return null;
  const total = days.reduce((sum, day) => sum + day.ups, 0),
    done = days.reduce((sum, day) => sum + day.executed_ups, 0),
    missing = days.reduce((sum, day) => sum + day.missing, 0);
  return (
    <details className="ups-summary">
      <summary>
        <b>{upsNumber.format(total)} UPS</b> nos serviços filtrados · {upsNumber.format(done)} executadas
        <span>Ver por equipe e dia</span>
      </summary>
      <div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Equipe</th>
              <th>Serviços</th>
              <th>UPS programadas</th>
              <th>UPS executadas</th>
            </tr>
          </thead>
          <tbody>
            {days.map(day => (
              <tr key={day.date + day.team}>
                <td>{day.date ? br(day.date) : 'Sem data'}</td>
                <td>{day.team || 'Sem equipe'}</td>
                <td>{day.services}</td>
                <td>
                  <b>{upsNumber.format(day.ups)}</b>
                  {day.missing > 0 && '*'}
                </td>
                <td>{upsNumber.format(day.executed_ups)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {missing > 0 && (
        <small>
          * {missing} {missing === 1 ? 'serviço está' : 'serviços estão'} sem UPS na Base de Dados e não{' '}
          {missing === 1 ? 'entra' : 'entram'} na soma.
        </small>
      )}
    </details>
  );
}
