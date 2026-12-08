use std::path::PathBuf;

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "of-server", version)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run database migrations.
    Migrate {
        #[command(subcommand)]
        target: Target,
    },
}

#[derive(Subcommand)]
enum Target {
    /// Apply ClickHouse migrations (reads CLICKHOUSE_* env vars).
    Clickhouse {
        #[arg(long)]
        dir: PathBuf,
    },
}

fn env_or(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    match Cli::parse().command {
        Command::Migrate {
            target: Target::Clickhouse { dir },
        } => {
            let database = env_or("CLICKHOUSE_DATABASE", "openfactory");
            let client = clickhouse::Client::default()
                .with_url(env_or("CLICKHOUSE_URL", "http://localhost:8123"))
                .with_user(env_or("CLICKHOUSE_USER", "default"))
                .with_password(env_or("CLICKHOUSE_PASSWORD", ""));
            let n = of_chmigrate::migrate(&client, &database, &dir).await?;
            println!("applied {n} migration(s)");
        }
    }
    Ok(())
}
