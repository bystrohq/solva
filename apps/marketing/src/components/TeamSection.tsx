const TEAM = [
  { name: 'Lucas de la Fuente', leader: true },
  { name: 'Leonardo Rearte', leader: false },
  { name: 'Emiliano Peralta', leader: false },
] as const

export function TeamSection() {
  return (
    <section className="team" id="equipo" aria-labelledby="equipo-title">
      <div className="wrap team-grid">
        <div>
          <p className="team-kicker">El equipo</p>
          <h2 className="h2" id="equipo-title">
            Bystro Labs
          </h2>
          <p className="team-note">El equipo que construye Solva.</p>
        </div>

        <div className="landing-card team-card">
          <div className="team-head">
            <span>Integrantes</span>
            <span className="team-count num" aria-hidden="true">
              03
            </span>
          </div>
          <ol className="team-list">
            {TEAM.map((person, index) => (
              <li className="team-row" key={person.name}>
                <span className="team-idx num" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="team-name">{person.name}</h3>
                {person.leader ? <span className="team-role">Líder</span> : null}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
