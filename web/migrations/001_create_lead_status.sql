create table if not exists lead_status (
  viewer_sub text not null,
  lead_id text not null,
  status text not null default 'New',
  notes text not null default '',
  updated_at timestamptz not null default now(),
  primary key (viewer_sub, lead_id)
);

create index if not exists lead_status_viewer_idx on lead_status (viewer_sub);
