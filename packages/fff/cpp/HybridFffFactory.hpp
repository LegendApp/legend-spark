#pragma once

#include "HybridFffFactorySpec.hpp"

namespace margelo::nitro::fff {

class HybridFffFactory final : public HybridFffFactorySpec {
 public:
  HybridFffFactory() : HybridObject(TAG) {}
  std::shared_ptr<Promise<std::shared_ptr<HybridFileFinderSpec>>> create(const InitOptions& options) override;
  std::shared_ptr<Promise<std::shared_ptr<HybridFileFinderSpec>>> openMapped(
      const std::string& basePath, const std::string& indexPath) override;
  std::shared_ptr<Promise<std::string>> healthCheckStatic(const std::optional<std::string>& testPath) override;
};

}  // namespace margelo::nitro::fff
