import {todayISO} from './calendarDates';

// A partir desta data a programação é feita só no sistema; o servidor aplica a mesma regra.
const PROGRAM_SHEET_END='2027-01-04';
export const programSheetActive=()=>todayISO()<PROGRAM_SHEET_END;
