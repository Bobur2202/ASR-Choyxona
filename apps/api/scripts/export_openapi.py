import json
import sys
from pathlib import Path

from app.core.config import Settings
from app.main import create_app


def export_openapi(output_path: Path) -> None:
    """Export FastAPI OpenAPI 3.x specification to disk."""
    settings = Settings(
        app_env="development",
        rate_limit_enabled=False,
        rate_limit_storage_uri="memory://",
    )
    app = create_app(custom_settings=settings)
    schema = app.openapi()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(schema, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def main() -> None:
    target = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else Path(__file__).resolve().parents[3] / "packages" / "shared" / "openapi.json"
    )
    export_openapi(target)
    print(f"OpenAPI schema exported to {target}")


if __name__ == "__main__":
    main()
