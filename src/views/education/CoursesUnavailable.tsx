import { loadRows } from '../../lib/rows'

/** A failed load is not an empty term, so this offers a retry and no "add course". */
export function CoursesUnavailable() {
  return (
    <div role="status">
      <p>Your courses couldn’t be loaded. Nothing has been removed.</p>
      <button type="button" class="btn" onClick={() => void loadRows('courses', true)}>Try again</button>
      <p><a href="#/calendar">Check the calendar</a></p>
    </div>
  )
}
