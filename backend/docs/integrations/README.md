# External Integrations

## Supported Platforms
- Google Ads API
- Meta Marketing API
- TikTok Ads API
- Snapchat Marketing API
- [Google Analytics 4](ga4.md) (read-only)

## Adding New Integrations
1. Create service in `services/{platform}/`
2. Implement signal collector
3. Add health calculation logic
4. Register in integration registry
5. Document API requirements

## Authentication
All API credentials stored in environment variables.
Never commit credentials to repository.
