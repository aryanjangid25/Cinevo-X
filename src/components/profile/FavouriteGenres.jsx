import Panel from './Panel'
import GenrePicker from '../movie/GenrePicker'

export default function FavouriteGenres() {
  return (
    <Panel title="Favourite genres" description="Shapes the Made For You row on your home page.">
      <GenrePicker />
    </Panel>
  )
}
