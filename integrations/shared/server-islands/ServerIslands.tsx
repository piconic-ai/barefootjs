import { IslandCounter } from './IslandCounter'
import { IslandDialog } from './IslandDialog'
import { ServerIslandsNote } from './ServerIslandsNote'
import { IslandThemeLabel, IslandThemeProvider } from './IslandTheme'

interface ServerIslandsUser {
  name: string
  email: string
}

interface ServerIslandsItem {
  id: string
  label: string
  count: number
}

interface ServerIslandsProps {
  token: string
  user: ServerIslandsUser
  theme: string
  items: ServerIslandsItem[]
}

/**
 * A server component (no "use client") that renders client components.
 * Nothing it receives is sent to the browser except the values it passes to
 * them: `token` and `user.email` never leave the server.
 */
export function ServerIslands({ token, user, theme, items }: ServerIslandsProps) {
  return (
    <section className="server-islands" data-sig={token.length}>
      <h2 className="server-islands-owner">{user.name}</h2>

      <div className="server-islands-single">
        <IslandCounter label={user.name} initial={1} />
      </div>

      <ul className="server-islands-list">
        {items.map(item => (
          <li key={item.id}>
            <IslandCounter label={item.label} initial={item.count} />
          </li>
        ))}
      </ul>

      <IslandDialog title={user.name}>
        <ServerIslandsNote summary={`${items.length} items`} />
        <IslandCounter label={`${user.name} in dialog`} initial={5} />
      </IslandDialog>

      <IslandThemeProvider initial={theme}>
        <IslandThemeLabel />
      </IslandThemeProvider>
    </section>
  )
}
