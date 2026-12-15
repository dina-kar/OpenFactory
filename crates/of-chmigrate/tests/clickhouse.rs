use of_chmigrate::{MigrateError, migrate};

#[tokio::test]
async fn migrate_is_idempotent_and_rejects_edits() {
    let Ok(url) = std::env::var("CLICKHOUSE_URL") else {
        eprintln!("CLICKHOUSE_URL unset; skipping ClickHouse integration test");
        return;
    };
    let client = clickhouse::Client::default()
        .with_url(url)
        .with_user(std::env::var("CLICKHOUSE_USER").unwrap_or_else(|_| "default".into()))
        .with_password(std::env::var("CLICKHOUSE_PASSWORD").unwrap_or_default());
    let db = format!("of_test_{}", uuid::Uuid::new_v4().simple());
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("0001_a.sql");
    std::fs::write(
        &file,
        "CREATE TABLE IF NOT EXISTS t (x UInt8) ENGINE = Memory;\n",
    )
    .unwrap();

    let r1 = migrate(&client, &db, dir.path()).await;
    let r2 = migrate(&client, &db, dir.path()).await;
    std::fs::write(
        &file,
        "CREATE TABLE IF NOT EXISTS t (x UInt16) ENGINE = Memory;\n",
    )
    .unwrap();
    let r3 = migrate(&client, &db, dir.path()).await;
    let count = client
        .query(&format!("SELECT count() FROM {db}._of_migrations"))
        .fetch_one::<u64>()
        .await;
    client
        .query(&format!("DROP DATABASE IF EXISTS {db}"))
        .execute()
        .await
        .unwrap();

    assert_eq!(r1.unwrap(), 1);
    assert_eq!(r2.unwrap(), 0);
    assert!(matches!(
        r3,
        Err(MigrateError::ChecksumMismatch { version: 1, .. })
    ));
    assert_eq!(count.unwrap(), 1);
}

fn test_client() -> Option<clickhouse::Client> {
    let url = std::env::var("CLICKHOUSE_URL").ok()?;
    Some(
        clickhouse::Client::default()
            .with_url(url)
            .with_user(std::env::var("CLICKHOUSE_USER").unwrap_or_else(|_| "default".into()))
            .with_password(std::env::var("CLICKHOUSE_PASSWORD").unwrap_or_default()),
    )
}

#[tokio::test]
async fn statements_run_verbatim_with_question_marks() {
    let Some(client) = test_client() else {
        eprintln!("CLICKHOUSE_URL unset; skipping ClickHouse integration test");
        return;
    };
    let db = format!("of_test_{}", uuid::Uuid::new_v4().simple());
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("0001_q.sql"),
        "CREATE TABLE IF NOT EXISTS t (x String DEFAULT 'a?b') ENGINE = Memory;\n",
    )
    .unwrap();

    let r = migrate(&client, &db, dir.path()).await;
    let default = client
        .query("SELECT default_expression FROM system.columns WHERE database = ? AND table = 't' AND name = 'x'")
        .bind(&db)
        .fetch_one::<String>()
        .await;
    client
        .query(&format!("DROP DATABASE IF EXISTS {db}"))
        .execute()
        .await
        .unwrap();

    assert_eq!(r.unwrap(), 1);
    assert_eq!(default.unwrap(), "'a?b'");
}

#[tokio::test]
async fn failed_statement_records_no_tracking_row() {
    let Some(client) = test_client() else {
        eprintln!("CLICKHOUSE_URL unset; skipping ClickHouse integration test");
        return;
    };
    let db = format!("of_test_{}", uuid::Uuid::new_v4().simple());
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("0001_bad.sql"),
        "CREATE TABLE IF NOT EXISTS t (x UInt8) ENGINE = Memory;\nTHIS IS NOT SQL;\n",
    )
    .unwrap();

    let r = migrate(&client, &db, dir.path()).await;
    let count = client
        .query(&format!("SELECT count() FROM {db}._of_migrations"))
        .fetch_one::<u64>()
        .await;
    client
        .query(&format!("DROP DATABASE IF EXISTS {db}"))
        .execute()
        .await
        .unwrap();

    assert!(matches!(r, Err(MigrateError::ClickHouse(_))));
    assert_eq!(count.unwrap(), 0);
}
