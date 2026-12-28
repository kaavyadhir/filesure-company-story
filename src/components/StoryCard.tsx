import type { Story } from '../domain/types';
import { Card } from './Primitives';

/**
 * The one-minute read. Every sentence comes from buildStory, which assembles
 * them from validated figures, so this component only lays them out.
 */
export function StoryCard({ story }: { story: Story }) {
  if (story.paragraphs.length === 0 && story.caveats.length === 0) return null;

  return (
    <Card
      title="The story in a minute"
      hint="Written from the filings in this dataset, not from any outside source."
      className="story"
    >
      <div className="story__body">
        {story.paragraphs.map((p) => (
          <p key={p.id} className="story__para">
            {p.text}
          </p>
        ))}
      </div>

      {story.caveats.length > 0 && (
        <div className="story__caveats">
          <p className="story__caveats-title">Read this alongside the story</p>
          <ul>
            {story.caveats.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
